import { z } from "zod";
import { ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireActiveLedger } from "@/server/application/use-cases/guards";
import type { AccountKind } from "@/server/domain";

const schema = z
  .object({
    kind: z.enum(["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"]),
    name: z.string().trim().min(1, "must not be blank").max(120),
    subtype: z.string().trim().min(1, "must not be blank").max(60),
    currency: z.string().trim().min(1).optional(),
    parentId: z.string().min(1).optional(),
    openedAt: z.iso.date(),
  })
  .refine((a) => (a.kind !== "ASSET" && a.kind !== "LIABILITY") || a.currency !== undefined, {
    message: "a currency is required for ASSET and LIABILITY accounts",
    path: ["currency"],
  });

export interface CreateAccountInput {
  ledgerId: string;
  actor: Actor;
  kind: AccountKind;
  name: string;
  subtype: string;
  /** Required for ASSET and LIABILITY: one currency per account. */
  currency?: string;
  /** Must be an account of the same kind. System accounts cannot be parents. */
  parentId?: string;
  /** Local date `YYYY-MM-DD`; nothing can be posted to the account before it. */
  openedAt: string;
}

export async function createAccount(deps: UseCaseDeps, input: CreateAccountInput): Promise<{ accountId: string }> {
  const params = parseInput(schema, input);

  return deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    await requireActiveLedger(tx, input.ledgerId);

    const issues: string[] = [];
    if (params.currency !== undefined && !(await tx.currencies.all()).some((c) => c.code === params.currency)) {
      issues.push(`currency: "${params.currency}" is not a known currency`);
    }
    if (params.parentId !== undefined) {
      const parent = (await tx.accounts.all()).find((a) => a.id === params.parentId);
      if (!parent) issues.push("parentId: no such account in this ledger");
      else if (parent.isSystem) issues.push("parentId: a system account cannot be a parent");
      else if (parent.kind !== params.kind) issues.push(`parentId: the parent is ${parent.kind}, the account is ${params.kind}`);
    }
    if (issues.length > 0) throw new ValidationError(issues);

    const accountId = deps.ids.newId();
    await tx.accounts.create({
      id: accountId,
      kind: params.kind,
      name: params.name,
      subtype: params.subtype,
      openedAt: params.openedAt,
      ...(params.currency !== undefined && { currency: params.currency }),
      ...(params.parentId !== undefined && { parentId: params.parentId }),
    });
    await tx.audit.append({
      actorId: input.actor.userId,
      action: "ACCOUNT_CREATED",
      entityType: "account",
      entityId: accountId,
      after: { kind: params.kind, name: params.name, subtype: params.subtype, currency: params.currency, parentId: params.parentId, openedAt: params.openedAt },
    });
    return { accountId };
  });
}
