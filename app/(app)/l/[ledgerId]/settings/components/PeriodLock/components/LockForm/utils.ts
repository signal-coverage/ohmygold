import { formatLocalDate } from "@/lib/format";
import { formSchema } from "@/lib/forms/checker";
import type { LockFormProps, LockValues } from "./types";

export function lockSchema({ lockedThrough, lastEndedDay }: LockFormProps) {
  return formSchema<LockValues, LockValues>((values, check) => {
    const date = check.localDate("date", values.date);
    if (date > lastEndedDay) check.fail("date", "Choose a day that has already ended.");
    if (date !== "" && lockedThrough !== undefined && date <= lockedThrough) check.fail("date", `Choose a day after ${formatLocalDate(lockedThrough)}, where the lock is now.`);
    return { date };
  });
}
