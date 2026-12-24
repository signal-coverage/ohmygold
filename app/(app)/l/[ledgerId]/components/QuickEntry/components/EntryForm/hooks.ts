import { useSyncExternalStore } from "react";
import { wallClock, type LocalDateTime } from "@/lib/format";
import { useQuickEntry } from "../../hooks";
import { destinations, foreignCurrency } from "../../utils";
import { CLOCK_TICK_MS } from "./consts";

function everyTick(look: () => void) {
  const timer = setInterval(look, CLOCK_TICK_MS);
  return () => clearInterval(timer);
}

const minuteOnTheWall = () => wallClock().slice(0, 16);

/** The date and time it is now. It looks again while on screen, and when a page kept alive is shown once more. */
export function useNowOnTheWall(): LocalDateTime {
  const minute = useSyncExternalStore(everyTick, minuteOnTheWall, minuteOnTheWall);
  return { date: minute.slice(0, 10), time: minute.slice(11) };
}

/** The changes to the draft that undo others: what was worked out or typed for the old figures. */
export function useDraftChanges() {
  const { form, book } = useQuickEntry();
  const { values, setField } = form;
  return {
    changeAmount(amount: string) {
      setField("amount", amount);
      setField("received", null);
    },
    changeRate(rate: string) {
      setField("rate", rate);
      setField("received", null);
    },
    pickAccount(field: "accountId" | "toAccountId", id: string) {
      const next = { ...values, [field]: id };
      setField(field, id);
      setField("received", null);
      if (next.toAccountId !== null && !destinations(next.accountId, book).some((a) => a.id === next.toAccountId)) setField("toAccountId", null);
      // A rate is the price of one currency.
      const priced = foreignCurrency(values, book);
      if (priced !== undefined && foreignCurrency(next, book) !== priced) setField("rate", "");
    },
  };
}
