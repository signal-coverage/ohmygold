import type { WalletMovement } from "@/lib/wallet/types";
import { FOREIGN_DATE_LOST, LOCKED_DATE } from "./consts";

/**
 * What annulling a movement loses, if anything. Its date cannot be kept either because a foreign currency has moved
 * since or because it is locked; with every figure in the functional currency only the second is possible.
 */
export function dateWarning({ keepsDate, currency, received }: WalletMovement, functional: string): string | undefined {
  if (keepsDate) return undefined;
  const isForeign = currency !== functional || (received !== undefined && received.currency !== functional);
  return isForeign ? FOREIGN_DATE_LOST : LOCKED_DATE;
}
