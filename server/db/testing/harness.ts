import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { startPrismaDevServer } from "@prisma/dev";
import pg from "pg";

const run = promisify(execFile);
const ROOT = realpathSync.native(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."));
const PRISMA_BIN = path.join(ROOT, "node_modules", "prisma", "dist", "prisma.js");

export interface TestDatabase {
  /** Connection string of a database that is empty at start. */
  url: string;
  /** "external" runs against a real server (TEST_DATABASE_URL); "embedded" is @prisma/dev (PGlite). */
  kind: "embedded" | "external";
  close(): Promise<void>;
}

const EMBEDDED_CLOSE_MS = 15_000;

/** True when tests that need a real Postgres (roles, row-level security, concurrency) can run. */
export const hasExternalDatabase = (): boolean => Boolean(process.env["TEST_DATABASE_URL"]);

/**
 * Starts an empty, throwaway database. With TEST_DATABASE_URL it creates a uniquely named database on that
 * server (and drops it on close); otherwise it boots an in-process Postgres through @prisma/dev.
 */
export async function startTestDatabase(): Promise<TestDatabase> {
  const external = process.env["TEST_DATABASE_URL"];
  if (external) return startExternal(external);
  const server = await startPrismaDevServer({ name: `ohmygold-test-${randomBytes(4).toString("hex")}`, persistenceMode: "stateless" });
  const url = server.database.prismaORMConnectionString;
  if (!url) {
    await server.close();
    throw new Error("@prisma/dev did not expose a connection string for the embedded database");
  }
  // Closing first sends the server's log of every statement to its dashboard, one by one: minutes after a large test. The
  // database is in memory and dies with the test process, so a long goodbye is not worth waiting for.
  const goodbye = () => new Promise<void>((resolve) => setTimeout(resolve, EMBEDDED_CLOSE_MS).unref());
  return { url, kind: "embedded", close: () => Promise.race([server.close(), goodbye()]) };
}

async function startExternal(adminUrl: string): Promise<TestDatabase> {
  const name = `ohmygold_test_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);
  await admin.end();
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return {
    url: url.toString(),
    kind: "external",
    close: async () => {
      const cleanup = new pg.Client({ connectionString: adminUrl });
      await cleanup.connect();
      await cleanup.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await cleanup.end();
    },
  };
}

/** Runs the Prisma CLI against `url`. Rejects with the CLI's output when it exits non-zero. */
export async function prisma(args: readonly string[], url: string): Promise<string> {
  try {
    const { stdout, stderr } = await run(process.execPath, [PRISMA_BIN, ...args], {
      cwd: ROOT,
      env: { ...process.env, DATABASE_URL: url, DO_NOT_TRACK: "1", PRISMA_DISABLE_TELEMETRY: "1", CI: "false" },
      maxBuffer: 16 * 1024 * 1024,
    });
    return `${stdout}${stderr}`;
  } catch (error) {
    const e = error as { stdout?: string; stderr?: string; message: string };
    throw new Error(`prisma ${args.join(" ")} failed:\n${e.stdout ?? ""}\n${e.stderr ?? ""}\n${e.message}`);
  }
}

/** Applies every committed migration (the only path that runs the hand-authored hardening). */
export async function migrateDatabase(url: string): Promise<string> {
  return prisma(["db", "migrate"], url);
}
