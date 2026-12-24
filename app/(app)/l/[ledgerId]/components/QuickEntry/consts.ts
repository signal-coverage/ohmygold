import { createContext } from "react";
import type { QuickEntryContextValue, QuickEntryTab, QuickEntryValues } from "./types";

export const QuickEntryContext = createContext<QuickEntryContextValue | null>(null);

export const TABS: readonly { id: QuickEntryTab; label: string }[] = [
  { id: "EXPENSE", label: "Gasto" },
  { id: "INCOME", label: "Ingreso" },
  { id: "TRANSFER", label: "Transferir" },
  { id: "CONVERSION", label: "Convertir" },
];

export const ACCOUNT_LABELS: Readonly<Record<QuickEntryTab, string>> = { EXPENSE: "Pagado con", INCOME: "Recibido en", TRANSFER: "Desde", CONVERSION: "Desde" };

export const EMPTY_VALUES: QuickEntryValues = {
  accountId: null,
  toAccountId: null,
  categoryId: null,
  amount: "",
  rate: "",
  received: null,
  date: null,
  note: "",
  rateAskedFor: null,
};

/** As long as the server takes a note. */
export const NOTE_MAX = 500;
