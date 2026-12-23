import { useState } from "react";
import { wallClock } from "@/lib/format";

/** When the row was first shown, on the wall clock the books use, in milliseconds. */
export function useNow(): number {
  const [now] = useState(() => Date.parse(wallClock()));
  return now;
}
