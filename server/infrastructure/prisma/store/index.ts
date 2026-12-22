import { StoreInvariantError } from "@/server/application/errors";
import type { LedgerTx } from "@/server/application/ports";

/** Composes the repositories over one transaction. Filled in by the next tasks. */
export function createLedgerTx(): LedgerTx {
  throw new StoreInvariantError("the Prisma repositories are not implemented yet");
}
