import { toInstant } from "@/lib/format";
import type { OperationValues } from "../../types";

/** Undefined while the date is half typed: the link then opens without one. */
export function instantOf({ date, time }: OperationValues["at"]): string | undefined {
  try {
    return toInstant(date, time);
  } catch {
    return undefined;
  }
}
