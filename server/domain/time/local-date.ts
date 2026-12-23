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

const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The last millisecond of a local calendar day (`YYYY-MM-DD`) in the timezone; daylight saving days are 23 or 25 hours long. */
export function endOfLocalDate(date: string, timezone: string): Date {
  const match = LOCAL_DATE.exec(date);
  if (!match) throw new Error(`Not a local date: ${date}`);
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // The first instant whose local date is after `date` lies between these bounds for every offset from -12 to +14.
  let low = Date.UTC(year, month - 1, day) - 15 * 3600 * 1000;
  let high = Date.UTC(year, month - 1, day + 2);
  if (toLocalDate(new Date(low), timezone) > date || toLocalDate(new Date(high), timezone) <= date) throw new Error(`Not a local date: ${date}`);
  while (high - low > 1) {
    const mid = low + Math.floor((high - low) / 2);
    if (toLocalDate(new Date(mid), timezone) > date) high = mid;
    else low = mid;
  }
  return new Date(high - 1);
}
