import { z } from "zod";
import type { AccountInfo, Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";

const schema = z.object({ ledgerId: z.string().min(1), actor: z.object({ userId: z.string().min(1) }) });

/** The chart of accounts, system accounts included, ordered by name then id. Balances come from `getBalances`. */
export async function listAccounts(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor }): Promise<AccountInfo[]> {
  const { ledgerId, actor } = parseInput(schema, input);
  return deps.uow.run({ ledgerId, actor, mode: "read" }, (tx) => tx.accounts.info());
}
