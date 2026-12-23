import { z } from "zod";
import { ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireAccount, requireActiveLedger } from "@/server/application/use-cases/guards";
import { d } from "@/server/domain";

const schema = z.object({
  accountId: z.string().min(1),
  asOf: z.date(),
  /** Signed plain decimal text: a liability or an overdraft is negative. */
  nativeAmount: z
    .string()
    .regex(/^-?\d+(\.\d+)?$/, "must be plain decimal text such as 1500.50")
    .transform((text) => d(text).toFixed()),
  evidenceRef: z.string().trim().min(1).max(500).optional(),
});

export interface DeclareBalanceAssertionInput {
  ledgerId: string;
  actor: Actor;
  accountId: string;
  /** The instant the balance was observed. One assertion per (account, instant): declaring again replaces it. */
  asOf: Date;
  /** What the account held, in its own currency. */
  nativeAmount: string;
  evidenceRef?: string;
}

/** Records what the user says an account held at an instant (a statement, a count). It checks nothing by itself: the integrity check compares it to the books. */
export async function declareBalanceAssertion(deps: UseCaseDeps, input: DeclareBalanceAssertionInput): Promise<void> {
  const params = parseInput(schema, input);

  await deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    await requireActiveLedger(tx, input.ledgerId);
    const account = await requireAccount(tx, params.accountId);
    if (account.currency === undefined) throw new ValidationError(["accountId: balance assertions apply to accounts that hold a currency"]);
    const currency = (await tx.currencies.all()).find((c) => c.code === account.currency);
    if (currency && d(params.nativeAmount).decimalPlaces() > currency.scale) {
      throw new ValidationError([`nativeAmount: ${currency.code} has ${currency.scale} decimal places, got ${params.nativeAmount}`]);
    }

    // R15: declaring what is already on record is a retry, not news; it leaves no second audit row.
    const existing = (await tx.assertions.all()).find((a) => a.accountId === params.accountId && a.asOf.getTime() === params.asOf.getTime());
    if (existing && existing.nativeAmount.equals(params.nativeAmount) && existing.evidenceRef === params.evidenceRef) return;

    await tx.assertions.upsert({
      id: deps.ids.newId(),
      accountId: params.accountId,
      asOf: params.asOf,
      nativeAmount: d(params.nativeAmount),
      ...(params.evidenceRef !== undefined && { evidenceRef: params.evidenceRef }),
    });
    await tx.audit.append({
      actorId: input.actor.userId,
      action: "BALANCE_ASSERTION_DECLARED",
      entityType: "account",
      entityId: params.accountId,
      after: { asOf: params.asOf, nativeAmount: params.nativeAmount, evidenceRef: params.evidenceRef },
    });
  });
}
