import { useState } from "react";
import type { JournalFilters } from "../JournalScreen/types";
import { applicable, problemsOf } from "./utils";

/** What the fields show, and what is wrong with it. Only what makes sense is applied. */
export function useFilterDraft(initial: JournalFilters, onChange: (filters: JournalFilters) => void) {
  const [draft, setDraft] = useState(initial);

  function change(part: JournalFilters) {
    const next = { ...draft, ...part };
    setDraft(next);
    onChange(applicable(next));
  }

  return { draft, change, errors: problemsOf(draft) };
}
