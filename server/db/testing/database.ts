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
