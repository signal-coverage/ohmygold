import type { SelectOption } from "@/components/ui/Select";
import { SYSTEM_KEYS } from "@/server/application/system-keys";
import type { OperationType } from "./types";

export const DIRECTION_OPTIONS = [
  { value: "INCREASE", label: "Subir" },
  { value: "DECREASE", label: "Bajar" },
] as const satisfies readonly SelectOption[];

/** The system account an operation's one line goes to; what it was for is its category. */
export const BOOKS_ACCOUNT_KEYS: Partial<Record<OperationType, string>> = { EXPENSE: SYSTEM_KEYS.expenses, INCOME: SYSTEM_KEYS.income };

export const NO_BOOKS_ACCOUNT = "Este libro se creó antes de las categorías y no admite gastos ni ingresos. Use un libro nuevo.";

/** The decimals an amount is read with where only its size matters, not whether its currency holds them. */
export const ANY_SCALE = 18;

/** As much as the API takes of a description. */
export const NOTE_MAX = 500;
