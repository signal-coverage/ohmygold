import type { PostCommand } from "@/server/application/commands";
import type { Ids, LedgerTx, OperationRecord } from "@/server/application/ports";
import { SYSTEM_ACCOUNT_OPENED_AT, fxClearingSpec, systemAccountsFor } from "@/server/application/system-keys";
import type { PostingContext } from "@/server/domain";

/** Every currency code a command mentions, once. */
export function currencyCodesOf(command: PostCommand): string[] {
  const codes = new Set<string>();
  const add = (money: { currency: string } | undefined) => {
    if (money) codes.add(money.currency);
  };
  switch (command.type) {
    case "OPENING_BALANCE":
      add(command.amount);
      if (command.cost?.kind === "EXPLICIT") add(command.cost.functional);
      break;
    case "INCOME":
      for (const line of command.incomeLines) add(line.amount);
      break;
    case "EXPENSE":
      for (const line of command.lines) add(line.amount);
      break;
    case "TRANSFER":
      add(command.amount);
      break;
    case "CONVERSION":
      add(command.from);
      add(command.to);
      add(command.executedFunctional);
      break;
    case "ADJUSTMENT":
      add(command.amount);
      break;
  }
  return [...codes];
}

/** A conversion routes through an FX clearing account of each of its two currencies. */
export function fxClearingCodes(command: PostCommand): string[] {
  return command.type === "CONVERSION" ? [command.from.currency, command.to.currency] : [];
}

/** Creates the `FX_CLEARING:<code>` system accounts that are missing. Safe to call repeatedly. */
export async function ensureFxClearing(tx: LedgerTx, codes: readonly string[], ids: Ids): Promise<void> {
  if (codes.length === 0) return;
  const existing = await tx.accounts.systemKeys();
  for (const code of new Set(codes)) {
    const spec = fxClearingSpec(code);
    if (existing.has(spec.key)) continue;
    await tx.accounts.create({
      id: ids.newId(),
      kind: spec.kind,
      name: spec.name,
      subtype: spec.subtype,
      currency: code,
      systemKey: spec.key,
      openedAt: SYSTEM_ACCOUNT_OPENED_AT,
    });
  }
}

/** Builds the context the domain planners run in. */
export async function loadPostingContext(tx: LedgerTx, effectiveAt: Date): Promise<PostingContext> {
  return {
    currencies: new Map((await tx.currencies.all()).map((c) => [c.code, c])),
    accounts: new Map((await tx.accounts.all()).map((a) => [a.id, a])),
    system: systemAccountsFor(await tx.accounts.systemKeys()),
    effectiveAt,
  };
}

export interface DuplicateWarning {
  operationId: string;
  reason: "SAME_ACCOUNT_DATE_AMOUNT_AND_DESCRIPTION";
}

export function duplicateWarnings(found: readonly OperationRecord[]): DuplicateWarning[] {
  return found.map((o) => ({ operationId: o.id, reason: "SAME_ACCOUNT_DATE_AMOUNT_AND_DESCRIPTION" }));
}
