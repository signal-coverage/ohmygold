import { addDays, formatInstant, toLocalDateTime, wallClock, type LocalDateTime } from "@/lib/format";
import { formSchema } from "@/lib/forms/checker";
import type { ReversalValues, ReversalRequest } from "./components/ReverseForm/types";

interface Calendar {
  lockedThrough?: string | undefined;
}

/**
 * R12: the first moment an explicit earlier date may take: the operation's own, or the first open day when that one is
 * locked. Undefined when no day before today is left.
 */
export function earlierDates(item: { effectiveAt: string }, { lockedThrough }: Calendar, now: string): LocalDateTime | undefined {
  const own = toLocalDateTime(item.effectiveAt);
  const isLocked = lockedThrough !== undefined && own.date <= lockedThrough;
  const start = isLocked ? { date: addDays(lockedThrough, 1), time: "00:00" } : own;
  return start.date < toLocalDateTime(now).date ? start : undefined;
}

export function reversalSchema(item: { effectiveAt: string }, { lockedThrough }: Calendar) {
  return formSchema<ReversalValues, ReversalRequest>((values, check) => {
    const reason = check.text("reason", values.reason, "Indique por qué se anula.");
    if (!values.isEarlier) return { reason };
    const effectiveAt = check.instant("at", values.at, item.effectiveAt);
    if (effectiveAt === "") return { reason };
    if (lockedThrough !== undefined && values.at.date <= lockedThrough) check.fail("at", "Ese día está bloqueado. Elija uno posterior.");
    else if (Date.parse(effectiveAt) < Date.parse(item.effectiveAt) || Date.parse(effectiveAt) > Date.parse(wallClock())) {
      check.fail("at", `Elija un momento entre el de la operación, ${formatInstant(item.effectiveAt)}, y ahora.`);
    }
    return { reason, effectiveAt };
  });
}
