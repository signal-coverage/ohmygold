import { z } from "zod";
import { UNCATEGORIZED } from "@/server/application/categories/consts";
import { AccountNotFoundError, ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { categoryOf, localDate, readReport, reportBase, requireOrderedRange } from "@/server/application/use-cases/reports-shared";
import { accountStatement, type AccountStatement } from "@/server/domain";

const schema = z.object({ ...reportBase, accountId: z.uuid(), from: localDate.optional(), to: localDate.optional() });

export interface GetAccountStatementInput {
  ledgerId: string;
  actor: Actor;
  accountId: string;
  /** Local dates `YYYY-MM-DD`, inclusive. */
  from?: string;
  to?: string;
  recordedUpTo?: Date;
}

/** Every posting on one account with its running balance; `from` opens with the balance carried from before it. */
export async function getAccountStatement(deps: UseCaseDeps, input: GetAccountStatementInput): Promise<AccountStatement> {
  const parsed = parseInput(schema, input);
  if (parsed.from !== undefined && parsed.to !== undefined) requireOrderedRange({ from: parsed.from, to: parsed.to });
  return readReport(deps, parsed, (ctx) => {
    const account = ctx.accounts.find((a) => a.id === parsed.accountId);
    if (!account) throw new AccountNotFoundError(parsed.accountId);
    // Spending, income and the like take postings in any currency, which have no balance in common.
    if (account.currency === undefined) throw new ValidationError(["accountId: el extracto solo se aplica a cuentas que tienen una moneda"]);
    // A movement without a note is told by what it was for.
    const operations = new Map([...ctx.operations].map(([id, o]) => [id, { description: o.description || (categoryOf(ctx, id)?.name ?? UNCATEGORIZED), type: o.type }]));
    return accountStatement({
      entries: ctx.entries,
      operations,
      account,
      ...(parsed.from !== undefined && { from: parsed.from }),
      ...(parsed.to !== undefined && { to: parsed.to }),
    });
  });
}
