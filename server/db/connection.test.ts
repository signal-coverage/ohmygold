import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadEnvFiles, migrationUrl } from "@/server/db/connection";

const pooled = "postgresql://owner:secret@ep-quiet-sun-a1b2-pooler.c-1.us-east-2.aws.neon.tech/neondb?sslmode=require";
const direct = "postgresql://owner:secret@ep-quiet-sun-a1b2.c-1.us-east-2.aws.neon.tech/neondb?sslmode=require";

describe("migrationUrl", () => {
  it("uses the direct connection of the same database, which migrations need behind a pooler", () => {
    expect(migrationUrl({ DATABASE_URL: pooled, DATABASE_URL_UNPOOLED: direct })).toBe(direct);
  });

  it("keeps a DATABASE_URL pointed elsewhere, so an override never migrates the database in .env", () => {
    const local = "postgres://owner:secret@localhost:5432/scratch";
    expect(migrationUrl({ DATABASE_URL: local, DATABASE_URL_UNPOOLED: direct })).toBe(local);
    const otherDatabase = "postgresql://owner:secret@ep-quiet-sun-a1b2-pooler.c-1.us-east-2.aws.neon.tech/scratch";
    expect(migrationUrl({ DATABASE_URL: otherDatabase, DATABASE_URL_UNPOOLED: direct })).toBe(otherDatabase);
  });

  it("falls back to DATABASE_URL where there is no separate direct connection", () => {
    expect(migrationUrl({ DATABASE_URL: pooled })).toBe(pooled);
    expect(migrationUrl({ DATABASE_URL: pooled, DATABASE_URL_UNPOOLED: "" })).toBe(pooled);
  });
});

describe("loadEnvFiles", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "env-files-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const write = (name: string, url: string) => writeFileSync(join(dir, name), `DATABASE_URL=${url}\n`);
  const load = (env: Record<string, string>) => {
    loadEnvFiles(env, dir);
    return env["DATABASE_URL"];
  };

  it("finds a connection kept only in .env.local, where `neon env pull` can put it", () => {
    write(".env.local", "from-local");
    expect(load({})).toBe("from-local");
  });

  it("reads .env when there is no .env.local", () => {
    write(".env", "from-env");
    expect(load({})).toBe("from-env");
  });

  it("prefers .env.local over .env, as Next does, so the app and the CLI reach the same database", () => {
    write(".env", "from-env");
    write(".env.local", "from-local");
    expect(load({})).toBe("from-local");
  });

  it("never replaces a DATABASE_URL given in the shell", () => {
    write(".env.local", "from-local");
    expect(load({ DATABASE_URL: "from-shell" })).toBe("from-shell");
  });
});
