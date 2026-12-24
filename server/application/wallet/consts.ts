import type { NewAccount } from "@/server/application/ports";

/** When the starter accounts open: early enough for anything a new user may want to record from the past. */
export const WALLET_OPENED_AT = "2000-01-01";

/** The description of a move between own accounts that was given no note. */
export const MOVE_DESCRIPTION = "Movimiento entre cuentas";

const category = (kind: "EXPENSE" | "INCOME", name: string) => ({ kind, name, subtype: "CUSTOM" });

/** The wallet a new user finds ready: a ledger in pesos with somewhere to keep money and the usual categories. */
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
    ...["Comida", "Transporte", "Servicios", "Salud", "Hogar", "Ocio", "Otros"].map((name) => category("EXPENSE", name)),
    ...["Sueldo", "Otros ingresos"].map((name) => category("INCOME", name)),
  ],
};
