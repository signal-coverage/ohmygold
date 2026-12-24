import type { AccountKind } from "./types";

export const KIND_HEADINGS: Readonly<Record<AccountKind, string>> = {
  ASSET: "Activos",
  LIABILITY: "Pasivos",
  INCOME: "Ingresos",
  EXPENSE: "Gastos",
  EQUITY: "Capital",
};
