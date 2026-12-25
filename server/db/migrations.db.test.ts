import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { migratedDatabase } from "./testing/database";
import { prisma } from "./testing/harness";

const db = migratedDatabase();

const DB_DIR = path.resolve(__dirname);
const MIGRATIONS_DIR = path.join(DB_DIR, "migrations", "app");
const SNAPSHOTS_DIR = path.join(DB_DIR, "migrations", "snapshots");
const lf = (text: string): string => text.replace(/\r\n/g, "\n");

/** The hardening matrix: every trigger a migration installs, as "table.trigger". Update it with the migration. */
const EXPECTED_TRIGGERS = [
  "account.account_currency_in_scope",
  "account.account_guard",
  "account.account_parent",
  "audit_log.audit_log_no_truncate",
  "audit_log.audit_log_no_update_delete",
  "currency.currency_code_scope",
  "currency.currency_guard",
  "journal_entry.journal_entry_no_truncate",
  "journal_entry.journal_entry_no_update_delete",
  "journal_entry.journal_entry_not_empty",
  "journal_entry.journal_entry_seq",
  "journal_entry.journal_entry_stamp",
  "ledger.ledger_guard",
  "operation.operation_no_truncate",
  "operation.operation_no_update_delete",
  "operation.operation_stamp",
  "posting.posting_currency_in_scope",
  "posting.posting_entry_balanced",
  "posting.posting_no_truncate",
  "posting.posting_no_update_delete",
  "posting.posting_validate",
];

const EXPECTED_TABLES = [
  "account",
  "audit_log",
  "balance_assertion",
  "category",
  "currency",
  "import_record",
  "journal_entry",
  "ledger",
  "ledger_member",
  "movement_category",
  "operation",
  "posting",
];

const APPEND_ONLY = ["operation", "journal_entry", "posting", "audit_log"];

describe("migration hygiene", () => {
  it("applies to an empty database and leaves it matching the contract, with nothing extra (db verify --strict)", async () => {
    const output = await prisma(["db", "verify", "--strict"], db.url);
    expect(output).not.toMatch(/drift|mismatch/i);
  });

  it("keeps the committed contract artifacts equal to a fresh emit", async () => {
    const out = mkdtempSync(path.join(tmpdir(), "ohmygold-emit-"));
    try {
      await prisma(["contract", "emit", "--output-path", out], db.url);
      for (const file of ["contract.json", "contract.d.ts"]) {
        expect(lf(readFileSync(path.join(out, file), "utf8")), `${file} is stale: run npm run db:emit`).toBe(lf(readFileSync(path.join(DB_DIR, file), "utf8")));
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it("forms one unbroken chain of migrations and keeps no orphan snapshot", () => {
    const migrations = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== "refs")
      .map((entry) => entry.name)
      .sort()
      .map((name) => JSON.parse(readFileSync(path.join(MIGRATIONS_DIR, name, "migration.json"), "utf8")) as { from: string | null; to: string });
    expect(migrations.length).toBeGreaterThan(0);
    expect(migrations[0]?.from ?? null, "the first migration starts from an empty database").toBeNull();
    for (let i = 1; i < migrations.length; i++) {
      expect(migrations[i]?.from, `migration ${i} starts where migration ${i - 1} ended`).toBe(migrations[i - 1]?.to);
    }
    const referenced = new Set(migrations.flatMap((m) => [m.from, m.to]).filter((hash): hash is string => typeof hash === "string"));
    const snapshots = readdirSync(SNAPSHOTS_DIR);
    expect(snapshots.filter((hash) => !referenced.has(hash)), "orphan snapshots").toEqual([]);
    expect([...referenced].filter((hash) => !snapshots.includes(hash)), "missing snapshots").toEqual([]);
  });
});

describe("hardening matrix", () => {
  it("covers exactly the expected tables", async () => {
    const tables = (await db.query(`SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY relname`)).rows.map((r) => r.relname);
    expect(tables, "a new table needs grants, an RLS declaration and an entry in this matrix").toEqual(EXPECTED_TABLES);
  });

  it("installs exactly the expected triggers", async () => {
    const rows = (
      await db.query(
        `SELECT c.relname || '.' || t.tgname AS name FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
         WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal AND t.tgname NOT LIKE 'prisma\\_dev\\_wal%' ORDER BY 1`,
      )
    ).rows.map((r) => r.name);
    expect(rows).toEqual(EXPECTED_TRIGGERS);
  });

  it("keeps a posting to an account, a currency and an amount, with no rate or converted value", async () => {
    const columns = (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'posting'`)).rows.map((r) => r.column_name);
    expect(columns.sort()).toEqual(["accountId", "amount", "createdAt", "createdBy", "currencyId", "entryId", "id", "ledgerId", "position"]);
  });

  it("keeps a ledger and a membership free of currencies and rate settings", async () => {
    const columnsOf = async (table: string) =>
      (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [table])).rows.map((r) => r.column_name).sort();
    expect(await columnsOf("ledger")).toEqual(["createdAt", "createdBy", "id", "lastSeq", "lockedThrough", "name", "sourceExportCode", "status"]);
    expect(await columnsOf("ledger_member")).toEqual(["createdAt", "createdBy", "id", "ledgerId", "role", "userId"]);
  });

  it("keeps no function that names exchange rates, converted values or ledger currencies", async () => {
    const rows = (
      await db.query(
        `SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace
         AND prosrc ~* 'exchange_rate|functionalAmount|rateSource|rateId|rateEffectiveAt|rateOrigin|functionalCurrency|displayCurrency|rateMaxAge' ORDER BY 1`,
      )
    ).rows;
    expect(rows).toEqual([]);
  });

  it("runs the posting validators and the ledger and currency guards with the owner rights and a pinned search_path (a replaced function loses both)", async () => {
    const rows = (
      await db.query(
        `SELECT proname, prosecdef, proconfig FROM pg_proc
         WHERE pronamespace = 'public'::regnamespace AND proname IN ('ledger_check_entry_balanced', 'ledger_guard_currency', 'ledger_guard_ledger', 'ledger_validate_posting') ORDER BY 1`,
      )
    ).rows;
    const hardened = { prosecdef: true, proconfig: ["search_path=pg_catalog, public"] };
    expect(rows).toEqual([
      { proname: "ledger_check_entry_balanced", ...hardened },
      { proname: "ledger_guard_currency", ...hardened },
      { proname: "ledger_guard_ledger", ...hardened },
      { proname: "ledger_validate_posting", ...hardened },
    ]);
  });

  it("keeps no function of the cost lots", async () => {
    const rows = (await db.query(`SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE '%lot%' ORDER BY 1`)).rows;
    expect(rows).toEqual([]);
  });

  it("enables row-level security on every table", async () => {
    const without = (
      await db.query(`SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND NOT relrowsecurity ORDER BY relname`)
    ).rows.map((r) => r.relname);
    expect(without).toEqual([]);
  });

  it("gives the application role no more than SELECT and INSERT on tables, and no UPDATE on append-only tables", async () => {
    const tablePrivileges = (
      await db.query(
        `SELECT table_name, privilege_type FROM information_schema.role_table_grants WHERE grantee = 'ohmygold_app' AND table_schema = 'public' ORDER BY 1, 2`,
      )
    ).rows;
    const forbidden = tablePrivileges.filter((r) => !["SELECT", "INSERT"].includes(r.privilege_type));
    expect(forbidden).toEqual([]);
    const columnUpdates = (
      await db.query(`SELECT DISTINCT table_name FROM information_schema.role_column_grants WHERE grantee = 'ohmygold_app' AND table_schema = 'public' AND privilege_type = 'UPDATE'`)
    ).rows.map((r) => r.table_name);
    expect(columnUpdates.filter((table) => APPEND_ONLY.includes(table))).toEqual([]);
  });
});
