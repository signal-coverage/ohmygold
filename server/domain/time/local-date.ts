/**
 * The books have no timezone. `effectiveAt` is the wall-clock time the user typed, stored as if it were UTC, so its
 * date is read straight off it and never shifts.
 */

/** Calendar date (YYYY-MM-DD) of an entry. */
export function dateOf(at: Date): string {
  return at.toISOString().slice(0, 10);
}

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The last millisecond of a calendar day (`YYYY-MM-DD`). */
export function endOfDate(date: string): Date {
  const end = new Date(`${date}T23:59:59.999Z`);
  if (!LOCAL_DATE.test(date) || Number.isNaN(end.getTime()) || dateOf(end) !== date) throw new Error(`No es una fecha: ${date}`);
  return end;
}
