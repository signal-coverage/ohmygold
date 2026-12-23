import type { PostCommand } from "@/server/application/commands";

/** Accounts, categories, rates and operations. Accounts and categories share one namespace: payloads refer to both. */
export type KeyPrefix = "ACC" | "CAT" | "RATE" | "OP";

/** What the file shows. Keys are otherwise free text: the import never reads anything into a prefix. */
const SHOWN_PREFIXES: Readonly<Record<KeyPrefix, string>> = { ACC: "CTA", CAT: "CAT", RATE: "TC", OP: "OP" };

export function localKey(prefix: KeyPrefix, n: number): string {
  return `${SHOWN_PREFIXES[prefix]}-${n}`;
}

/** `id -> key`, numbered from 1 in the order given. */
export function assignKeys(prefix: KeyPrefix, ids: readonly string[]): ReadonlyMap<string, string> {
  return new Map(ids.map((id, i) => [id, localKey(prefix, i + 1)]));
}

/** The same command with every account reference replaced: ids to keys on export, keys to ids on import. */
export function mapAccountRefs(command: PostCommand, map: (ref: string) => string): PostCommand {
  const lines = <L extends { accountId: string }>(list: readonly L[]): L[] => list.map((l) => ({ ...l, accountId: map(l.accountId) }));
  const fee = <F extends { expenseAccountId: string }>(value: F | undefined) => (value === undefined ? {} : { fee: { ...value, expenseAccountId: map(value.expenseAccountId) } });
  switch (command.type) {
    case "OPENING_BALANCE":
    case "ADJUSTMENT":
      return { ...command, accountId: map(command.accountId) };
    case "INCOME":
      return {
        ...command,
        assetAccountId: map(command.assetAccountId),
        incomeLines: lines(command.incomeLines),
        ...(command.deductionLines && { deductionLines: lines(command.deductionLines) }),
      };
    case "EXPENSE":
      return { ...command, assetAccountId: map(command.assetAccountId), lines: lines(command.lines) };
    case "TRANSFER":
    case "CONVERSION":
      return { ...command, fromAccountId: map(command.fromAccountId), toAccountId: map(command.toAccountId), ...fee(command.fee) };
  }
}
