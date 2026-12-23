"use client";

import { trpc } from "@/lib/trpc/client";

/** Marks everything read from the books as out of date, after a write that moves them. Pages on screen load it again. */
export function useRefreshBooks(): () => void {
  const utils = trpc.useUtils();
  return () => {
    for (const books of [utils.account, utils.operation, utils.report, utils.audit]) void books.invalidate();
  };
}
