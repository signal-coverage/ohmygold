import type { SelectOption } from "@/components/ui/Select";
import { SYSTEM_KEYS } from "@/server/application/system-keys";
import type { OperationType } from "./types";

export const COST_OPTIONS = [
  { value: "EXPLICIT", label: "Sé cuánto costó" },
  { value: "ASSUMED_AT_MARKET", label: "Usar el tipo de cambio de ese día" },
] as const satisfies readonly SelectOption[];

export const DIRECTION_OPTIONS = [
  { value: "INCREASE", label: "Subir" },
  { value: "DECREASE", label: "Bajar" },
] as const satisfies readonly SelectOption[];

export const RATE_CODES: ReadonlySet<string> = new Set(["RATE_STALE", "RATE_NOT_FOUND"]);

/** The system account an operation's one line goes to; what it was for is its category. */
export const BOOKS_ACCOUNT_KEYS: Partial<Record<OperationType, string>> = { EXPENSE: SYSTEM_KEYS.expenses, INCOME: SYSTEM_KEYS.income };

export const NO_BOOKS_ACCOUNT = "Este libro se creó antes de las categorías y no admite gastos ni ingresos. Use un libro nuevo.";

/** As much as the API takes of a description. */
export const NOTE_MAX = 500;
