import { z } from "zod";
import { IdempotencyConflictError, ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireActiveLedger } from "@/server/application/use-cases/guards";
import type { AccountKind } from "@/server/domain";

const schema = z
  .object({
    accountId: z.uuid().optional(),
    kind: z.enum(["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"]),
    name: z.string().trim().min(1, "no puede estar vacío").max(120),
    subtype: z.string().trim().min(1, "no puede estar vacío").max(60),
    currency: z.string().trim().min(1).optional(),
    parentId: z.uuid().optional(),
    openedAt: z.iso.date(),
  })
  .refine((a) => (a.kind !== "ASSET" && a.kind !== "LIABILITY") || a.currency !== undefined, {
    message: "las cuentas ASSET y LIABILITY necesitan una moneda",
    path: ["currency"],
  })
  .refine((a) => a.kind !== "INCOME" && a.kind !== "EXPENSE", { message: "las categorías se gestionan en Categorías", path: ["kind"] });

export interface CreateAccountInput {
  ledgerId: string;
  actor: Actor;
  /** R15: a UUID the client generated before sending, so a retry cannot create a second account. Omit it to let the server choose. */
  accountId?: string;
  /** INCOME and EXPENSE are refused: what money came from or went to is a category, not an account. */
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

/** Same id and same account again returns the original with `replayed: true` and writes nothing; the same id for a different account is an idempotency conflict. */
export async function createAccount(deps: UseCaseDeps, input: CreateAccountInput): Promise<{ accountId: string; replayed: boolean }> {
  const params = parseInput(schema, input);

  return deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    await requireActiveLedger(tx, input.ledgerId);

    if (params.accountId !== undefined) {
      const existing = (await tx.accounts.info()).find((a) => a.id === params.accountId);
      if (existing) {
        const same =
          existing.kind === params.kind &&
          existing.name === params.name &&
          existing.subtype === params.subtype &&
          existing.currency === params.currency &&
          existing.parentId === params.parentId &&
          existing.openedAt === params.openedAt &&
          !existing.isSystem;
        if (!same) throw new IdempotencyConflictError(params.accountId);
        return { accountId: existing.id, replayed: true };
      }
    }

    const issues: string[] = [];
    if (params.currency !== undefined && !(await tx.currencies.all()).some((c) => c.code === params.currency)) {
      issues.push(`currency: "${params.currency}" no es una moneda conocida`);
    }
    if (params.parentId !== undefined) {
      const parent = (await tx.accounts.all()).find((a) => a.id === params.parentId);
      if (!parent) issues.push("parentId: no existe esa cuenta en este libro");
      else if (parent.isSystem) issues.push("parentId: una cuenta del sistema no puede tener subcuentas");
      else if (parent.kind !== params.kind) issues.push(`parentId: la cuenta superior es ${parent.kind} y esta es ${params.kind}`);
    }
    if (issues.length > 0) throw new ValidationError(issues);

    const accountId = params.accountId ?? deps.ids.newId();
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
    return { accountId, replayed: false };
  });
}
