"use client";

import { useCallback, useState } from "react";

/**
 * A key for one intended write (R15): the same for every retry of it, so the server replays instead of repeating. Call
 * `reset` once the write succeeded, and only then.
 */
export function useIdempotencyKey(): { key: string; reset: () => void } {
  const [key, setKey] = useState(() => crypto.randomUUID() as string);
  const reset = useCallback(() => setKey(crypto.randomUUID()), []);
  return { key, reset };
}
