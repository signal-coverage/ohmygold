import { formatLocalDate } from "@/lib/format";
import { formSchema } from "@/lib/forms/checker";
import type { ReopenValues } from "./types";

export function reopenSchema(lockedThrough: string) {
  return formSchema<ReopenValues, ReopenValues>((values, check) => {
    const date = check.localDate("date", values.date);
    if (date >= lockedThrough) check.fail("date", `Choose a day before ${formatLocalDate(lockedThrough)}, where the lock is now.`);
    return { date, reason: check.text("reason", values.reason, "Say why it is reopened.") };
  });
}
