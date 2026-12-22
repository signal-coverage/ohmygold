import { DomainError } from "@/server/domain/errors";

export class InvalidTimezoneError extends DomainError {
  constructor(timezone: string) {
    super("TIMEZONE_INVALID", `Unknown IANA timezone: ${timezone}`);
  }
}

/** Local calendar date (YYYY-MM-DD) of an instant in the given IANA timezone. */
export function toLocalDate(instant: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(instant);
  } catch {
    throw new InvalidTimezoneError(timezone);
  }
}

/** A reversal is dated today by default so closed periods are never silently restated (R12). */
export function defaultReversalDate(now: Date, timezone: string): string {
  return toLocalDate(now, timezone);
}
