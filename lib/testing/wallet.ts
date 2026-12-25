import type { RouterOutputs } from "@/lib/trpc/client";
import { account, uuid, type TestAccount } from "./accounts";

export type TestWalletOverview = RouterOutputs["wallet"]["overview"];
export type TestWalletMovement = RouterOutputs["wallet"]["movements"]["items"][number];
export type TestWalletAccount = TestWalletOverview["accounts"][number];

export const BANCO: TestWalletAccount = { accountId: uuid(101), name: "Banco", subtype: "BANK", currency: "ARS", balance: "960", hasMovements: true };
export const EFECTIVO: TestWalletAccount = { accountId: uuid(102), name: "Efectivo", subtype: "CASH", currency: "ARS", balance: "250", hasMovements: true };
export const DOLARES: TestWalletAccount = { accountId: uuid(103), name: "Dólares", subtype: "BANK", currency: "USD", balance: "90", hasMovements: false };
export const COMIDA_ID = uuid(111);
export const SUELDO_ID = uuid(112);
export const AHORRO_ID = uuid(131);
export const CAMBIO_ID = uuid(132);

/** What `category.list` answers for that wallet: one category of each type. */
export const CATEGORIES: RouterOutputs["category"]["list"] = [
  { id: COMIDA_ID, type: "EXPENSE", name: "Comida", icon: "food", colour: "orange", movements: 3 },
  { id: SUELDO_ID, type: "INCOME", name: "Sueldo", icon: "salary", colour: "emerald", movements: 0 },
  { id: AHORRO_ID, type: "TRANSFER", name: "Ahorro", icon: "transfer", colour: "teal", movements: 0 },
  { id: CAMBIO_ID, type: "CONVERSION", name: "Cambio", icon: "transfer", colour: "sky", movements: 0 },
];

const holding = ({ accountId, name, currency, subtype }: TestWalletAccount): TestAccount => ({ ...account(0, { name, kind: "ASSET", currency, subtype }), id: accountId });

/** What `account.list` answers for the wallet of `overview()`: its money accounts. */
export const WALLET_ACCOUNTS: TestAccount[] = [BANCO, EFECTIVO, DOLARES].map(holding);

const MONTHS = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];

/** Six months ending in December 2026, with these figures in it and nothing before. */
export function flow(currency: string, spent: string, earned: string): TestWalletOverview["flows"][number] {
  const trend = MONTHS.map((month, i) => (i === MONTHS.length - 1 ? { month, spent, earned } : { month, spent: "0", earned: "0" }));
  return { currency, spent, earned, trend };
}

/** A month of a new wallet: 250 pesos spent on food and 500 earned, with some dollars aside. */
export function overview(over: Partial<TestWalletOverview> = {}): TestWalletOverview {
  return {
    currency: "ARS",
    month: "2026-12",
    available: [
      { currency: "ARS", amount: "1210" },
      { currency: "USD", amount: "90" },
    ],
    accounts: [BANCO, EFECTIVO, DOLARES],
    flows: [flow("ARS", "250", "500")],
    spending: [{ currency: "ARS", total: "250", categories: [{ categoryId: COMIDA_ID, name: "Comida", icon: "food", colour: "orange", amount: "250", percent: 100 }] }],
    ...over,
  };
}

/** An expense of 250 pesos from the bank, unless told otherwise. */
export function movement(over: Partial<TestWalletMovement> = {}): TestWalletMovement {
  return {
    operationId: uuid(201),
    type: "EXPENSE",
    description: "Supermercado",
    effectiveAt: "2026-12-22T18:00:00.000Z",
    direction: "OUT",
    accountName: BANCO.name,
    categoryName: "Comida",
    amount: "-250",
    currency: "ARS",
    keepsDate: true,
    draft: { kind: "EXPENSE", accountId: BANCO.accountId, categoryId: COMIDA_ID, amount: "250", note: "Supermercado" },
    ...over,
  };
}
