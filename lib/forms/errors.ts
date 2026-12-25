import type { BelowZeroAccount } from "@/server/domain";

const UNREACHABLE = "No se pudo conectar con el servidor. Revise su conexión e inténtelo de nuevo.";
const UNKNOWN = "Algo salió mal. Inténtelo de nuevo.";

/** Rejections whose own message names ids or machine dates, in words a reader can act on. */
const EXPLANATIONS: Readonly<Record<string, string>> = {
  ACCOUNT_HAS_MOVEMENTS: "La cuenta ya tiene movimientos, así que no se puede cargar un saldo inicial. Para corregir el saldo, registre un ajuste desde «Movimientos».",
  ACCOUNT_CLOSED: "Una de estas cuentas está cerrada. Primero reábrala desde Cuentas.",
  ALREADY_REVERSED: "Esta operación ya fue anulada.",
  BEFORE_ACCOUNT_OPEN: "Esa fecha es anterior a la apertura de una de las cuentas. Elija una fecha posterior u otra cuenta.",
  IDEMPOTENCY_CONFLICT: "Ya se guardó un intento anterior, con datos distintos. Revise lo guardado antes de reintentar.",
  RATE_NOT_FOUND: "No hay un tipo de cambio para esa moneda en esa fecha o antes.",
  RATE_STALE: "El último tipo de cambio de esa moneda es demasiado antiguo para esa fecha.",
  REVERSAL_DATE_INVALID: "Una anulación no puede tener fecha anterior a la operación que anula ni fecha futura.",
  REVERSAL_OF_REVERSAL: "Una anulación no se puede anular. En su lugar, registre la operación de nuevo.",
};

/** `lines.0.amount: must be ...`: the path is for programmers. */
const FIELD_PATH = /^(?:\(root\)|[a-zA-Z]\w*(?:\.\w+)*): /;

function validationMessage(message: string): string {
  const text = message
    .split("; ")
    .map((issue) => issue.replace(FIELD_PATH, ""))
    .join("; ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** tRPC sends rejected input as a JSON list of Zod issues; everything else the API says is already written for people. */
function issueMessages(message: string): string | undefined {
  if (!message.startsWith("[")) return undefined;
  try {
    const issues = JSON.parse(message) as { message?: unknown }[];
    return issues.flatMap((issue) => (typeof issue.message === "string" ? [issue.message] : [])).join(" ") || undefined;
  } catch {
    return undefined;
  }
}

/** What the server attaches to a rejection, beyond its message. */
function dataOf(error: unknown) {
  return error instanceof Error && "data" in error ? (error.data as { appCode?: unknown; belowZero?: unknown } | null | undefined) : undefined;
}

/** The application's own code for a rejection (`RATE_STALE`, `PERIOD_LOCKED`, ...), if the server sent one. */
export function appCodeOf(error: unknown): string | undefined {
  const code = dataOf(error)?.appCode;
  return typeof code === "string" ? code : undefined;
}

/** The accounts a refused write would leave below zero, when that is why it was refused. */
export function belowZeroOf(error: unknown): BelowZeroAccount[] | undefined {
  const accounts = dataOf(error)?.belowZero;
  return Array.isArray(accounts) ? (accounts as BelowZeroAccount[]) : undefined;
}

/** The sentence to show for whatever a submit threw. */
export function submitErrorMessage(error: unknown): string {
  if (!(error instanceof Error) || error.message === "") return UNKNOWN;
  if (/^(Failed to fetch|fetch failed|Load failed|NetworkError)/.test(error.message)) return UNREACHABLE;
  const code = appCodeOf(error);
  if (code === "PERIOD_LOCKED") return `Esa fecha está en un período bloqueado: ${error.message}. Elija una fecha posterior.`;
  if (code === "VALIDATION") return validationMessage(error.message);
  return EXPLANATIONS[code ?? ""] ?? issueMessages(error.message) ?? error.message;
}
