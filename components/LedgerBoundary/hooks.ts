import { toCurrentLedger } from "@/lib/ledger/access";
import type { CurrentLedger } from "@/lib/ledger/types";
import { trpc } from "@/lib/trpc/client";
import { isAccessLost } from "@/lib/trpc/errors";
import { UNREACHABLE_CODES, UNREACHABLE_MESSAGE } from "./consts";

type LedgerState =
  | { status: "loading" }
  | { status: "ready"; current: CurrentLedger }
  | { status: "failed"; message: string; retry?: () => void; isRetrying: boolean };

export function useLedgerState(ledgerId: string): LedgerState {
  const { data, error, isFetching, refetch } = trpc.ledger.overview.useQuery({ ledgerId });
  // A failed background refresh keeps what is already on screen, unless it says the ledger is no longer the reader's.
  if (data && !isAccessLost(error)) return { status: "ready", current: toCurrentLedger(data) };
  if (!error) return { status: "loading" };
  if (UNREACHABLE_CODES.has(error.data?.code ?? "")) return { status: "failed", message: UNREACHABLE_MESSAGE, isRetrying: false };
  return { status: "failed", message: error.message, retry: () => void refetch(), isRetrying: isFetching };
}
