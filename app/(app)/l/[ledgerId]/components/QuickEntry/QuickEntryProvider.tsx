"use client";

import { QuickEntryContext } from "./consts";
import { useQuickEntryState } from "./hooks";
import type { QuickEntryProviderProps } from "./types";

/** Holds the panel's draft above the home's sections, so it outlives the panel being moved and can be filled from them. */
export function QuickEntryProvider({ children }: QuickEntryProviderProps) {
  return <QuickEntryContext value={useQuickEntryState()}>{children}</QuickEntryContext>;
}
