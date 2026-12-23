const UNREACHABLE = "The server could not be reached. Check your connection and try again.";
const UNKNOWN = "Something went wrong. Try again.";

/** Rejections whose own message names ids or machine dates, in words a reader can act on. */
const EXPLANATIONS: Readonly<Record<string, string>> = {
  ACCOUNT_CLOSED: "One of these accounts is closed. Reopen it from Accounts first.",
  ALREADY_REVERSED: "This operation has already been reversed.",
  BEFORE_ACCOUNT_OPEN: "That date is before one of the accounts was opened. Choose a later date or another account.",
  IDEMPOTENCY_CONFLICT: "An earlier attempt was already saved, with different details. Check what was saved before you try again.",
  LOT_ACTIVITY_OUT_OF_ORDER: "The account already has later operations in that currency. Choose a later date and time, or reverse those operations first.",
  LOT_IN_USE: "A later operation already used the money this one brought in. Reverse that later operation first.",
  LOTS_INSUFFICIENT: "The account does not hold that much on that date. Check the amount, the account and the date.",
  RATE_NOT_FOUND: "There is no exchange rate for that currency on or before that date.",
  RATE_STALE: "The latest exchange rate for that currency is too old for that date.",
  REVERSAL_DATE_INVALID: "A reversal cannot be dated before the operation it reverses, nor in the future.",
  REVERSAL_OF_REVERSAL: "A reversal cannot be reversed. Record the operation again instead.",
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

/** The application's own code for a rejection (`RATE_STALE`, `PERIOD_LOCKED`, ...), if the server sent one. */
export function appCodeOf(error: unknown): string | undefined {
  const data = error instanceof Error && "data" in error ? (error.data as { appCode?: unknown } | null | undefined) : undefined;
  return typeof data?.appCode === "string" ? data.appCode : undefined;
}

/** The sentence to show for whatever a submit threw. */
export function submitErrorMessage(error: unknown): string {
  if (!(error instanceof Error) || error.message === "") return UNKNOWN;
  if (/^(Failed to fetch|fetch failed|Load failed|NetworkError)/.test(error.message)) return UNREACHABLE;
  const code = appCodeOf(error);
  if (code === "PERIOD_LOCKED") return `That date is in a locked period: ${error.message}. Choose a later date.`;
  if (code === "VALIDATION") return validationMessage(error.message);
  return EXPLANATIONS[code ?? ""] ?? issueMessages(error.message) ?? error.message;
}
