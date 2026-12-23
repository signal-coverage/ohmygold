import { isLocalDate } from "@/lib/format";
import type { JournalFilters } from "../JournalScreen/types";
import { BACKWARDS, NOT_A_DATE } from "./consts";

/** A date input reports years like 0002 while one is typed, and five digits when one too many is. */
export function problemsOf({ from, to }: JournalFilters): { from?: string; to?: string } {
  const isFromWrong = from !== undefined && !isLocalDate(from);
  const isToWrong = to !== undefined && !isLocalDate(to);
  const isBackwards = !isFromWrong && !isToWrong && from !== undefined && to !== undefined && from > to;
  return { from: isFromWrong ? NOT_A_DATE : undefined, to: isToWrong ? NOT_A_DATE : isBackwards ? BACKWARDS : undefined };
}

/** The filters without the dates that have a problem. */
export function applicable(filters: JournalFilters): JournalFilters {
  const problems = problemsOf(filters);
  return { ...filters, from: problems.from === undefined ? filters.from : undefined, to: problems.to === undefined ? filters.to : undefined };
}
