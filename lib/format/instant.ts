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

/** An instant in the ledger's timezone, such as "Dec 22, 2026, 23:15". */
export function formatInstant(instant: string, tz: string): string {
  const { date, time } = toLocalDateTime(instant, tz);
  return `${formatLocalDate(date)}, ${time}`;
}

/** The date and time it is now in a timezone: where a `DateTimeField` starts. */
export function nowIn(tz: string): LocalDateTime {
  return toLocalDateTime(new Date().toISOString(), tz);
}

/** The day `days` after a local date. */
export function addDays(localDate: string, days: number): string {
  return Temporal.PlainDate.from(localDate).add({ days }).toString();
}
