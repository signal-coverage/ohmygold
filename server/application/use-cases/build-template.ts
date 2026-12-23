import { randomUUID } from "node:crypto";
import { SYSTEM_CURRENCIES } from "@/server/application/system-currencies";
import { SYSTEM_ACCOUNT_OPENED_AT, SYSTEM_ACCOUNT_SPECS } from "@/server/application/system-keys";
import { localKey } from "@/server/application/workbook/keys";
import type { AccountRow, CurrencyRow, JournalRow, OperationRow, RateRow, WorkbookData } from "@/server/application/workbook/model";
import { EXAMPLE_PREFIX, WORKBOOK_SCHEMA_VERSION, type SheetName } from "@/server/application/workbook/schema";
import { RULE_VERSION } from "@/server/domain";

const example = (key: string): string => `${EXAMPLE_PREFIX}-${key}`;
const CASH = example(localKey("ACC", 1));
const BANK = example(localKey("ACC", 2));
const FOOD = example(localKey("CAT", 1));
const SALARY = example(localKey("CAT", 2));

type Unplaced<T> = Omit<T, "at">;

/** Data rows start under the header, which is row 1. */
function placed<T>(sheet: SheetName, rows: readonly Unplaced<T>[]): (Unplaced<T> & { at: { sheet: SheetName; row: number } })[] {
  return rows.map((row, i) => ({ at: { sheet, row: i + 2 }, ...row }));
}

function systemAccounts(categories: boolean): Unplaced<AccountRow>[] {
  return SYSTEM_ACCOUNT_SPECS.filter((s) => (s.kind === "INCOME" || s.kind === "EXPENSE") === categories).map((s, i) => ({
    key: localKey(categories ? "CAT" : "ACC", i + 1),
    name: s.name,
    kind: s.kind,
    subtype: s.subtype,
    openedAt: SYSTEM_ACCOUNT_OPENED_AT,
    status: "OPEN",
    systemKey: s.key,
  }));
}

function exampleOperation(row: Pick<OperationRow, "key" | "type" | "effectiveAt" | "description" | "summary">, command: Record<string, unknown>): Unplaced<OperationRow> {
  return { ...row, ruleVersion: RULE_VERSION, payload: { type: row.type, effectiveAt: row.effectiveAt, description: row.description, ...command } };
}

/**
 * An empty workbook to fill in by hand, in the very format an export has. The currency catalog and the accounts every
 * ledger owns are real rows; the rest are examples whose keys start with `EXAMPLE_PREFIX`, which the reader refuses, so they
 * can never end up in somebody's books. The functional currency is blank: guessing them would be silent.
 */
export function buildTemplate(opts: { exportCode?: string; exportedAt?: Date } = {}): WorkbookData {
  const exampleAccount = { openedAt: "2026-01-01", status: "OPEN" } as const;
  const exampleRate = { base: "USD", quote: "ARS", source: "MANUAL", sourceType: "MANUAL" } as const;
  return {
    meta: {
      schemaVersion: WORKBOOK_SCHEMA_VERSION,
      exportCode: opts.exportCode ?? randomUUID(),
      functionalCurrency: "",
      ruleVersion: RULE_VERSION,
      exportedAt: (opts.exportedAt ?? new Date()).toISOString(),
    },
    currencies: placed<CurrencyRow>("Currencies", SYSTEM_CURRENCIES.map(({ code, kind, scale }) => ({ code, kind, scale }))),
    accounts: placed<AccountRow>("Accounts", [
      ...systemAccounts(false),
      { ...exampleAccount, key: CASH, name: "Efectivo", kind: "ASSET", subtype: "CASH", currency: "ARS" },
      { ...exampleAccount, key: BANK, name: "Cuenta en dólares", kind: "ASSET", subtype: "BANK", currency: "USD" },
    ]),
    categories: placed<AccountRow>("Categories", [
      ...systemAccounts(true),
      { ...exampleAccount, key: FOOD, name: "Comida", kind: "EXPENSE", subtype: "CUSTOM" },
      { ...exampleAccount, key: SALARY, name: "Sueldo", kind: "INCOME", subtype: "CUSTOM" },
    ]),
    rates: placed<RateRow>("Rates", [
      { ...exampleRate, key: example(localKey("RATE", 1)), rate: "1200.5", effectiveAt: "2026-01-01T00:00:00.000Z" },
      { ...exampleRate, key: example(localKey("RATE", 2)), rate: "1250", effectiveAt: "2026-02-01T00:00:00.000Z" },
    ]),
    operations: placed<OperationRow>("Operations", [
      exampleOperation(
        { key: example("OP-1"), type: "OPENING_BALANCE", effectiveAt: "2026-01-01T15:00:00.000Z", description: "Efectivo inicial", summary: "Efectivo 1000 ARS" },
        { accountId: CASH, amount: { currency: "ARS", amount: "1000" } },
      ),
      exampleOperation(
        { key: example("OP-2"), type: "EXPENSE", effectiveAt: "2026-01-02T15:00:00.000Z", description: "Supermercado", summary: "Comida 250.5 ARS; Efectivo -250.5 ARS" },
        { assetAccountId: CASH, lines: [{ accountId: FOOD, amount: { currency: "ARS", amount: "250.5" } }] },
      ),
    ]),
    journal: placed<JournalRow>("Journal", [
      { accountKey: CASH, currency: "ARS", native: "749.5", functional: "749.5" },
      { accountKey: FOOD, currency: "ARS", native: "250.5", functional: "250.5" },
    ]),
  };
}
