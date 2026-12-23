import { useState } from "react";
import type { JournalFilters } from "../JournalScreen/types";

/** What the fields show. It is applied as it is, except an end before the start. */
export function useFilterDraft(initial: JournalFilters, onChange: (filters: JournalFilters) => void) {
  const [draft, setDraft] = useState(initial);
  const isBackwards = ({ from, to }: JournalFilters) => from !== undefined && to !== undefined && from > to;

  function change(part: JournalFilters) {
    const next = { ...draft, ...part };
    setDraft(next);
    onChange(isBackwards(next) ? { ...next, to: undefined } : next);
  }

  return { draft, change, isBackwards: isBackwards(draft) };
}
