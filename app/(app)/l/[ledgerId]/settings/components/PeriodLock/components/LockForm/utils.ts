import { formatLocalDate } from "@/lib/format";
import { formSchema } from "@/lib/forms/checker";
import type { LockFormProps, LockValues } from "./types";

export function lockSchema({ lockedThrough, lastEndedDay }: LockFormProps) {
  return formSchema<LockValues, LockValues>((values, check) => {
    const date = check.localDate("date", values.date);
    if (date > lastEndedDay) check.fail("date", "Elija un día que ya haya terminado.");
    if (date !== "" && lockedThrough !== undefined && date <= lockedThrough) check.fail("date", `Elija un día posterior al ${formatLocalDate(lockedThrough)}, donde está el bloqueo ahora.`);
    return { date };
  });
}
