import { Temporal } from "temporal-polyfill";

export interface LocalDateTime {
  /** `YYYY-MM-DD` */
  date: string;
  /** `HH:MM` */
  time: string;
}

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME = /^\d{2}:\d{2}(:\d{2})?$/;

/**
 * The instant of a local date and time in the ledger's timezone, as the ISO text the API takes. When daylight saving
 * skips that time it moves forward by the gap; when it happens twice, the first one is taken. Throws a `RangeError` for a
 * date or time that does not exist.
 */
export function toInstant(localDate: string, time: string, tz: string): string {
  if (!LOCAL_DATE.test(localDate) || !LOCAL_TIME.test(time)) throw new RangeError(`Not a local date and time: ${JSON.stringify([localDate, time])}`);
  return Temporal.PlainDateTime.from(`${localDate}T${time}`, { overflow: "reject" })
    .toZonedDateTime(tz, { disambiguation: "compatible" })
    .toInstant()
    .toString();
}

/** What the clock on the wall shows at an instant, to the minute: the value of a `DateTimeField`. */
export function toLocalDateTime(instant: string, tz: string): LocalDateTime {
  const local = Temporal.Instant.from(instant).toZonedDateTimeISO(tz);
  return { date: local.toPlainDate().toString(), time: local.toPlainTime().toString({ smallestUnit: "minute" }) };
}

/** A calendar day, such as "Jan 5, 2026". It has no timezone, so none can move it. */
export function formatLocalDate(localDate: string): string {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${localDate}T00:00:00Z`));
}

/** A month `YYYY-MM`, such as "Jan 2026". */
export function formatMonth(month: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
}

/** An instant in the ledger's timezone, such as "Dec 22, 2026, 23:15". */
export function formatInstant(instant: string, tz: string): string {
  const { date, time } = toLocalDateTime(instant, tz);
  return `${formatLocalDate(date)}, ${time}`;
}

/** The date and time it is now in a timezone: where a `DateTimeField` starts. */
export function nowIn(tz: string): LocalDateTime {
  return toLocalDateTime(new Date().toISOString(), tz);
}

/** The days `isLocalDate` accepts, for the `min` and `max` of a date input. */
export const FIRST_DATE = "1900-01-01";
export const LAST_DATE = "9999-12-31";

/** Whether it is a day of the calendar. A year before 1900 is taken for one still being typed. */
export function isLocalDate(text: string): boolean {
  if (!LOCAL_DATE.test(text) || text < FIRST_DATE) return false;
  try {
    Temporal.PlainDate.from(text);
    return true;
  } catch {
    return false;
  }
}

/** The last millisecond of a local day. */
export function endOfDay(localDate: string, tz: string): string {
  return new Date(Date.parse(toInstant(addDays(localDate, 1), "00:00", tz)) - 1).toISOString();
}

/** The day `days` after a local date. */
export function addDays(localDate: string, days: number): string {
  return Temporal.PlainDate.from(localDate).add({ days }).toString();
}
