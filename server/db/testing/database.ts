import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect } from "vitest";
import pg from "pg";
import { type TestDatabase, migrateDatabase, startTestDatabase } from "./harness";

export interface MigratedDatabase {
  readonly url: string;
  readonly kind: TestDatabase["kind"];
  /** Runs `fn` on a fresh connection that is closed afterwards. */
  withClient<T>(fn: (client: pg.Client) => Promise<T>): Promise<T>;
  /** Shorthand for a single statement on its own connection. */
  query(text: string, values?: unknown[]): Promise<pg.QueryResult>;
}

/** Registers hooks that boot a throwaway database, apply every committed migration and tear it down. */
export function migratedDatabase(): MigratedDatabase {
  let database: TestDatabase | undefined;

  beforeAll(async () => {
    database = await startTestDatabase();
    await migrateDatabase(database.url);
    if (database.kind === "embedded") await allowAppRoleOnEmbeddedServer(database.url);
  });

  afterAll(async () => {
    await database?.close();
  });

  const current = (): TestDatabase => {
    if (!database) throw new Error("database is not started");
    return database;
  };

  const withClient = async <T>(fn: (client: pg.Client) => Promise<T>): Promise<T> => {
    const client = new pg.Client({ connectionString: current().url });
    await client.connect();
    try {
      return await fn(client);
    } finally {
      await client.end();
    }
  };

  return {
    get url() {
      return current().url;
    },
    get kind() {
      return current().kind;
    },
    withClient,
    query: (text, values) => withClient((c) => c.query(text, values as unknown[] | undefined)),
  };
}

export const newId = (): string => randomUUID();

/** Postgres SQLSTATE classes the schema tests assert on. */
export const SQLSTATE = {
  uniqueViolation: "23505",
  foreignKeyViolation: "23503",
  restrictViolation: "23001",
  checkViolation: "23514",
  notNullViolation: "23502",
  insufficientPrivilege: "42501",
} as const;

/** Asserts that `promise` rejects with a Postgres error carrying one of `codes`. */
export async function expectSqlError(promise: Promise<unknown>, ...codes: string[]): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught, "expected the statement to be rejected").toBeDefined();
  const code = (caught as { code?: string }).code;
  expect(codes, `unexpected error: ${(caught as Error).message}`).toContain(code);
}

/**
 * The embedded @prisma/dev server runs its own bookkeeping (schema _prisma_dev_wal) on every write. A non-superuser role
 * cannot execute it, so writes made as the application role would fail for reasons that have nothing to do with our
 * schema. This grants that role the dev server's internals; it does not apply to a real Postgres (TEST_DATABASE_URL).
 */
async function allowAppRoleOnEmbeddedServer(url: string): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const present = await client.query(`SELECT 1 FROM pg_roles WHERE rolname = 'ohmygold_app'`);
    const wal = await client.query(`SELECT 1 FROM pg_namespace WHERE nspname = '_prisma_dev_wal'`);
    if (present.rowCount === 0 || wal.rowCount === 0) return;
    await client.query(`GRANT USAGE ON SCHEMA _prisma_dev_wal TO ohmygold_app`);
    await client.query(`GRANT ALL ON ALL TABLES IN SCHEMA _prisma_dev_wal TO ohmygold_app`);
    await client.query(`GRANT ALL ON ALL SEQUENCES IN SCHEMA _prisma_dev_wal TO ohmygold_app`);
    await client.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA _prisma_dev_wal TO ohmygold_app`);
  } finally {
    await client.end();
  }
}
