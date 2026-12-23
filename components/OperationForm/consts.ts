import type { SelectOption } from "@/components/ui/Select";

export const COST_OPTIONS = [
  { value: "EXPLICIT", label: "Sé cuánto costó" },
  { value: "ASSUMED_AT_MARKET", label: "Usar el tipo de cambio de ese día" },
] as const satisfies readonly SelectOption[];

export const DIRECTION_OPTIONS = [
  { value: "INCREASE", label: "Subir" },
  { value: "DECREASE", label: "Bajar" },
] as const satisfies readonly SelectOption[];

export const RATE_CODES: ReadonlySet<string> = new Set(["RATE_STALE", "RATE_NOT_FOUND"]);

/** The system account a fee goes to unless another is chosen. */
export const FEES_KEY = "FEES_AND_TAXES";
