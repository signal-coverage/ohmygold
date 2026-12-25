import type { WalletMovement } from "@/lib/wallet/types";
import { LOCKED_DATE } from "./consts";

/** What annulling a movement loses, if anything: its date, when that one is locked. */
export function dateWarning({ keepsDate }: WalletMovement): string | undefined {
  return keepsDate ? undefined : LOCKED_DATE;
}
