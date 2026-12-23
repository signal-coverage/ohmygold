import { useState } from "react";

/** When the row was first shown, in milliseconds. */
export function useNow(): number {
  const [now] = useState(() => Date.now());
  return now;
}
