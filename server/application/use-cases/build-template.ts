import { randomUUID } from "node:crypto";
import { SYSTEM_CURRENCIES } from "@/server/application/system-currencies";
import { SYSTEM_ACCOUNT_OPENED_AT, SYSTEM_ACCOUNT_SPECS, SYSTEM_KEYS } from "@/server/application/system-keys";
import { localKey } from "@/server/application/workbook/keys";
import type { AccountRow, CategoryRow, CurrencyRow, JournalRow, OperationRow, RateRow, WorkbookData } from "@/server/application/workbook/model";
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

const systemKeyInFile = (systemKey: string): string => localKey("ACC", SYSTEM_ACCOUNT_SPECS.findIndex((s) => s.key === systemKey) + 1);

function systemAccounts(): Unplaced<AccountRow>[] {
  return SYSTEM_ACCOUNT_SPECS.map((s) => ({
    key: systemKeyInFile(s.key),
    name: s.name,
    kind: s.kind,
    subtype: s.subtype,
    openedAt: SYSTEM_ACCOUNT_OPENED_AT,
    status: "OPEN",
    systemKey: s.key,
  }));
}

function exampleOperation(row: Pick<OperationRow, "key" | "type" | "effectiveAt" | "description" | "category" | "summary">, command: Record<string, unknown>): Unplaced<OperationRow> {
  return { ...row, ruleVersion: RULE_VERSION, payload: { type: row.type, effectiveAt: row.effectiveAt, description: row.description, ...command } };
}

/**
 * An empty workbook to fill in by hand, in the very format an export has. The currency catalog and the accounts every
 * ledger owns are real rows; the rest are examples whose keys start with `EXAMPLE_PREFIX`, which the reader refuses, so they
 * can never end up in somebody's books. The functional currency is blank: guessing them would be silent.
 */
export function buildTemplate(opts: { exportCode?: string; exportedAt?: Date } = {}): WorkbookData {
  const expenses = systemKeyInFile(SYSTEM_KEYS.expenses);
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
      ...systemAccounts(),
      { ...exampleAccount, key: CASH, name: "Efectivo", kind: "ASSET", subtype: "CASH", currency: "ARS" },
      { ...exampleAccount, key: BANK, name: "Cuenta en dólares", kind: "ASSET", subtype: "BANK", currency: "USD" },
    ]),
    categories: placed<CategoryRow>("Categories", [
      { key: FOOD, type: "EXPENSE", name: "Comida", icon: "food", colour: "orange", status: "ACTIVE" },
      { key: SALARY, type: "INCOME", name: "Sueldo", icon: "salary", colour: "emerald", status: "ACTIVE" },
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
        { key: example("OP-2"), type: "EXPENSE", effectiveAt: "2026-01-02T15:00:00.000Z", description: "Supermercado", category: FOOD, summary: "Gastos 250.5 ARS; Efectivo -250.5 ARS" },
        { assetAccountId: CASH, lines: [{ accountId: expenses, amount: { currency: "ARS", amount: "250.5" } }] },
      ),
    ]),
    journal: placed<JournalRow>("Journal", [
      { accountKey: CASH, currency: "ARS", native: "749.5", functional: "749.5" },
      // The account is real, but this total is an example's: its mark gets it refused with the operation behind it.
      { accountKey: example(expenses), currency: "ARS", native: "250.5", functional: "250.5" },
    ]),
  };
}
