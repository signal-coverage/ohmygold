import { addDays, formatInstant, toLocalDateTime, type LocalDateTime } from "@/lib/format";
import { formSchema } from "@/lib/forms/checker";
import type { ReversalValues, ReversalRequest } from "./components/ReverseForm/types";

interface Calendar {
  timezone: string;
  lockedThrough?: string | undefined;
}

/**
 * R12: the first moment an explicit earlier date may take: the operation's own, or the first open day when that one is
 * locked. Undefined when no day before today is left.
 */
export function earlierDates(item: { effectiveAt: string }, { timezone, lockedThrough }: Calendar, now: string): LocalDateTime | undefined {
  const own = toLocalDateTime(item.effectiveAt, timezone);
  const isLocked = lockedThrough !== undefined && own.date <= lockedThrough;
  const start = isLocked ? { date: addDays(lockedThrough, 1), time: "00:00" } : own;
  return start.date < toLocalDateTime(now, timezone).date ? start : undefined;
}

export function reversalSchema(item: { effectiveAt: string }, { timezone, lockedThrough }: Calendar) {
  return formSchema<ReversalValues, ReversalRequest>((values, check) => {
    const reason = check.text("reason", values.reason, "Say why it is reversed.");
    if (!values.isEarlier) return { reason };
    const effectiveAt = check.instant("at", values.at, timezone, item.effectiveAt);
    if (effectiveAt === "") return { reason };
    if (lockedThrough !== undefined && values.at.date <= lockedThrough) check.fail("at", "That day is locked. Choose a later one.");
    else if (Date.parse(effectiveAt) < Date.parse(item.effectiveAt) || Date.parse(effectiveAt) > Date.now()) {
      check.fail("at", `Choose a time from the operation's own, ${formatInstant(item.effectiveAt, timezone)}, up to now.`);
    }
    return { reason, effectiveAt };
  });
}
