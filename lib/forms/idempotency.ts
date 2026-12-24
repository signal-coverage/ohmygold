"use client";

import { useCallback, useState } from "react";
import { randomUuid } from "./uuid";

/**
 * A key for one intended write (R15): the same for every retry of it, so the server replays instead of repeating. Call
 * `reset` once the write succeeded, and only then.
 */
export function useIdempotencyKey(): { key: string; reset: () => void } {
  const [key, setKey] = useState(randomUuid);
  const reset = useCallback(() => setKey(randomUuid()), []);
  return { key, reset };
}
