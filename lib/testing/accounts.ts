import type { RouterOutputs } from "@/lib/trpc/client";
import { LEDGER_A } from "./ledgers";

export type TestAccount = RouterOutputs["account"]["list"][number];

/** A readable id that is still a uuid: `uuid(7)`. */
export const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export function account(n: number, over: Partial<TestAccount> & Pick<TestAccount, "name" | "kind">): TestAccount {
  return { id: uuid(n), ledgerId: LEDGER_A, subtype: "CUSTOM", status: "OPEN", openedAt: "2026-01-01", isSystem: false, ...over };
}

const system = (n: number, systemKey: string, name: string, kind: TestAccount["kind"], over: Partial<TestAccount> = {}) =>
  account(n, { name, kind, systemKey, isSystem: true, subtype: "SYSTEM", openedAt: "1900-01-01", ...over });

export const BANK_ARS = account(1, { name: "Bank", kind: "ASSET", currency: "ARS", subtype: "BANK" });
export const CASH_ARS = account(2, { name: "Cash", kind: "ASSET", currency: "ARS", subtype: "CASH" });
export const BANK_USD = account(3, { name: "Dollars", kind: "ASSET", currency: "USD", subtype: "BANK" });
export const WALLET_USD = account(4, { name: "Wallet", kind: "ASSET", currency: "USD", subtype: "WALLET" });
export const CARD_ARS = account(5, { name: "Card", kind: "LIABILITY", currency: "ARS", subtype: "PAYABLE" });
export const SALARY = account(6, { name: "Salary", kind: "INCOME" });
export const FOOD = account(7, { name: "Food", kind: "EXPENSE" });
export const BANK_EUR = account(8, { name: "Euros", kind: "ASSET", currency: "EUR", subtype: "BANK" });
export const OPENING = system(20, "OPENING_BALANCES", "Opening Balances", "EQUITY");
export const FX_GAIN = system(21, "REALIZED_FX_GAIN", "Realized FX Gain", "INCOME");
export const FX_LOSS = system(22, "REALIZED_FX_LOSS", "Realized FX Loss", "EXPENSE");
export const ROUNDING = system(23, "ROUNDING", "Rounding", "EXPENSE");
export const UNRECONCILED = system(24, "UNRECONCILED_DIFFERENCE", "Unreconciled Difference", "EXPENSE");
export const CLEARING_USD = system(28, "FX_CLEARING:USD", "FX Clearing USD", "ASSET", { currency: "USD" });
export const CLEARING_ARS = system(29, "FX_CLEARING:ARS", "FX Clearing ARS", "ASSET", { currency: "ARS" });
export const CLEARING_EUR = system(30, "FX_CLEARING:EUR", "FX Clearing EUR", "ASSET", { currency: "EUR" });
/** Where spending and income are posted; what they were for is a category, not an account. */
export const SPENDING = system(31, "EXPENSES", "Gastos", "EXPENSE");
export const EARNINGS = system(32, "INCOME", "Ingresos", "INCOME");

export const SYSTEM_ACCOUNTS = [OPENING, FX_GAIN, FX_LOSS, ROUNDING, UNRECONCILED, CLEARING_USD, CLEARING_ARS, CLEARING_EUR, SPENDING, EARNINGS];
export const ACCOUNTS = [BANK_ARS, CASH_ARS, BANK_USD, WALLET_USD, CARD_ARS, SALARY, FOOD, BANK_EUR, ...SYSTEM_ACCOUNTS];
