import type { NewAccount } from "@/server/application/ports";

/** When the starter accounts open: early enough for anything a new user may want to record from the past. */
export const WALLET_OPENED_AT = "2000-01-01";

/** The title of a move between own accounts that has neither a note nor a category. It is never stored. */
export const UNTITLED_MOVE = "Movimiento entre cuentas";

export const OPENING_DESCRIPTION = "Saldo inicial";

/** What the wallet writes where the engine asks why: the origin of a rate, or the reason for a reversal. */
export const WALLET_REASONS = {
  expenseCost: "Costo de los dólares gastados",
  lastExchange: "Cotización del último cambio",
  lotCost: "Costo de los últimos dólares",
  stated: "Valor del cambio indicado",
  edit: "Editado desde el inicio",
  annul: "Anulado desde el inicio",
} as const;

/** The wallet a new user finds ready: a ledger in pesos with somewhere to keep money, and nothing recorded in it. */
export const STARTER_WALLET: {
  name: string;
  functionalCurrency: string;
  accounts: readonly Pick<NewAccount, "kind" | "name" | "subtype" | "currency">[];
} = {
  name: "Mi billetera",
  functionalCurrency: "ARS",
  accounts: [
    { kind: "ASSET", name: "Banco", subtype: "BANK", currency: "ARS" },
    { kind: "ASSET", name: "Efectivo", subtype: "CASH", currency: "ARS" },
    { kind: "ASSET", name: "Dólares", subtype: "BANK", currency: "USD" },
  ],
};
