import { join } from "node:path";
import { config } from "dotenv";

/**
 * Loads the env files the Prisma CLI needs, with the precedence Next gives the app: the shell, then
 * `.env.local`, then `.env`. `neon env pull` writes to either file, and neither may replace a shell value.
 */
export function loadEnvFiles(env: Record<string, string | undefined>, dir = "."): void {
  config({ path: [join(dir, ".env.local"), join(dir, ".env")], processEnv: env as Record<string, string>, quiet: true });
}

/**
 * The connection string for migrations and other CLI commands. They need a direct connection: behind a
 * transaction-mode pooler (Neon's `DATABASE_URL`) session state does not survive between statements.
 *
 * `DATABASE_URL_UNPOOLED` is used only when it is the same database as `DATABASE_URL` without the pooler.
 * A `DATABASE_URL` overridden in the shell (another server, the test harness) must win over the one in the env files.
 */
export function migrationUrl(env: Readonly<Record<string, string | undefined>>): string {
  const url = env["DATABASE_URL"]!;
  const direct = env["DATABASE_URL_UNPOOLED"];
  return direct && url.replace("-pooler.", ".") === direct ? direct : url;
}
