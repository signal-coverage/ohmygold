import { formatLocalDate } from "@/lib/format";
import { formSchema } from "@/lib/forms/checker";
import type { ReopenValues } from "./types";

export function reopenSchema(lockedThrough: string) {
  return formSchema<ReopenValues, ReopenValues>((values, check) => {
    const date = check.localDate("date", values.date);
    if (date >= lockedThrough) check.fail("date", `Elija un día anterior al ${formatLocalDate(lockedThrough)}, donde está el bloqueo ahora.`);
    return { date, reason: check.text("reason", values.reason, "Indique por qué se reabre.") };
  });
}
