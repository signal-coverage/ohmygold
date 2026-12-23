import { Temporal } from "temporal-polyfill";

export interface LocalDateTime {
  /** `YYYY-MM-DD` */
  date: string;
  /** `HH:MM` */
  time: string;
}

// The books have no timezone: a date and time of an entry travel and are shown exactly as typed, written as if UTC.
// Only system timestamps (when something was recorded or checked) are real instants, shown on this computer's clock.

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME = /^\d{2}:\d{2}(:\d{2})?$/;

/** The typed date and time as the ISO text the API takes. Throws a `RangeError` for one that does not exist. */
export function toInstant(localDate: string, time: string): string {
  if (!LOCAL_DATE.test(localDate) || !LOCAL_TIME.test(time)) throw new RangeError(`Not a local date and time: ${JSON.stringify([localDate, time])}`);
  return `${Temporal.PlainDateTime.from(`${localDate}T${time}`, { overflow: "reject" }).toString({ smallestUnit: "second" })}Z`;
}

/** The date and time of an entry, to the minute: the value of a `DateTimeField`. */
export function toLocalDateTime(instant: string): LocalDateTime {
  const text = new Date(instant).toISOString();
  return { date: text.slice(0, 10), time: text.slice(11, 16) };
}

/** What the clock on this computer's wall shows now, written as if UTC: "now" for the dates of the books. */
export function wallClock(at: Date = new Date()): string {
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString();
}

/** A calendar day, such as "5 ene 2026". */
export function formatLocalDate(localDate: string): string {
  return new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${localDate}T00:00:00Z`));
}

/** A month `YYYY-MM`, such as "ene 2026". */
export function formatMonth(month: string): string {
  return new Intl.DateTimeFormat("es-AR", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
}

/** The date and time of an entry, such as "22 dic 2026, 23:15". */
export function formatInstant(instant: string): string {
  const { date, time } = toLocalDateTime(instant);
  return `${formatLocalDate(date)}, ${time}`;
}

/** A system timestamp, on this computer's clock. */
export function formatTimestamp(instant: string): string {
  return formatInstant(wallClock(new Date(instant)));
}

/** The date and time it is now: where a `DateTimeField` starts. */
export function nowLocal(): LocalDateTime {
  return toLocalDateTime(wallClock());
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

/** The last millisecond of a day of the books. */
export function endOfDay(localDate: string): string {
  return `${localDate}T23:59:59.999Z`;
}

/** The last real instant of a day on this computer: up to when "recorded by the end of that day" reaches. */
export function endOfRecordedDay(localDate: string): string {
  const [year, month, day] = localDate.split("-").map(Number) as [number, number, number];
  return new Date(year, month - 1, day, 23, 59, 59, 999).toISOString();
}

/** The day `days` after a local date. */
export function addDays(localDate: string, days: number): string {
  return Temporal.PlainDate.from(localDate).add({ days }).toString();
}
