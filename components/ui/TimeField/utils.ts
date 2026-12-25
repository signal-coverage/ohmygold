import { parseTime, type Time } from "@internationalized/date";

/** An `HH:MM` as the field takes it. Null for anything else. */
export function toTime(text: string): Time | null {
  try {
    return parseTime(text);
  } catch {
    return null;
  }
}
