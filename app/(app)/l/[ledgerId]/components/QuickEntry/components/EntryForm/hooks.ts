import { useRef, useState, useSyncExternalStore } from "react";
import { wallClock } from "@/lib/format";
import { useQuickEntry } from "../../hooks";
import { categoryTypeOf, destinations, foreignCurrency } from "../../utils";
import { CLOCK_TICK_MS } from "./consts";

function everyTick(look: () => void) {
  const timer = setInterval(look, CLOCK_TICK_MS);
  return () => clearInterval(timer);
}

const dayOnTheWall = () => wallClock().slice(0, 10);

/** The day it is. It looks again while on screen, and when a page kept alive is shown once more. */
export function useTodayOnTheWall(): string {
  return useSyncExternalStore(everyTick, dayOnTheWall, dayOnTheWall);
}

/** The changes to the draft that undo others: what was worked out or typed for the old figures. */
export function useDraftChanges() {
  const { form, tab, book } = useQuickEntry();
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
      if (next.toAccountId !== null && !destinations(next.accountId, book).some((a) => a.id === next.toAccountId)) {
        setField("toAccountId", null);
        next.toAccountId = null;
      }
      // A category belongs to one list.
      const list = categoryTypeOf(tab, values, book);
      if (list !== undefined && categoryTypeOf(tab, next, book) !== list) setField("categoryId", null);
      // A rate is the price of one currency.
      const priced = foreignCurrency(values, book);
      if (priced !== undefined && foreignCurrency(next, book) !== priced) setField("rate", "");
    },
  };
}

/** The dialog that adds a category from the panel, which then chooses it. */
export function useNewCategory() {
  const { form } = useQuickEntry();
  // The number of the opening on screen, 0 while the dialog is closed.
  const [opening, setOpening] = useState(0);
  const onScreen = useRef(0);
  const openings = useRef(0);
  function show(next: number) {
    onScreen.current = next;
    setOpening(next);
  }
  return {
    isOpen: opening !== 0,
    open: () => show(++openings.current),
    close: () => show(0),
    /** The form holds the one of its own opening, so a save answered after that was closed chooses nothing. */
    choose(categoryId: string) {
      if (onScreen.current !== opening) return;
      form.setField("categoryId", categoryId);
      show(0);
    },
  };
}
