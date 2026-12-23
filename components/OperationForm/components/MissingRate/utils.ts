import { toInstant } from "@/lib/format";
import type { Book, OperationValues } from "../../types";

/** Undefined while the date is half typed: the link then opens without one. */
export function instantOf({ date, time }: OperationValues["at"], { timezone }: Book): string | undefined {
  try {
    return toInstant(date, time, timezone);
  } catch {
    return undefined;
  }
}
