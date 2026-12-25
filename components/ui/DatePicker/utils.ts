import { parseDate, type CalendarDate } from "@internationalized/date";

/** A `YYYY-MM-DD` as the calendar takes it: a day, with no time and no zone to move it. Null for anything else. */
export function toCalendarDate(text: string): CalendarDate | null {
  try {
    return parseDate(text);
  } catch {
    return null;
  }
}
