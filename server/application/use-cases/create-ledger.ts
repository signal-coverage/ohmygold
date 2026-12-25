import { z } from "zod";
import { IdempotencyConflictError, NotAMemberError, ValidationError } from "@/server/application/errors";
import type { Actor, LedgerTx } from "@/server/application/ports";
import { SYSTEM_ACCOUNT_OPENED_AT, SYSTEM_ACCOUNT_SPECS } from "@/server/application/system-keys";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";

const schema = z.object({
  ledgerId: z.uuid(),
  name: z.string().trim().min(1, "no puede estar vacío").max(120),
  functionalCurrency: z.string().trim().min(1),
});

export interface CreateLedgerInput {
  /** Chosen by the client: it is the idempotency key of the creation. */
  ledgerId: string;
  name: string;
  /** Code of a system catalog currency. */
  functionalCurrency: string;
  actor: Actor;
}

/**
 * Writes a new ledger inside a `create` unit of work whose ledger does not exist yet: the ledger itself, `actor` as its
 * OWNER, the system accounts and the audit row.
 */
export async function seedLedgerInTx(
  tx: LedgerTx,
  deps: UseCaseDeps,
  input: { ledgerId: string; actor: Actor; name: string; functionalCurrency: string },
): Promise<void> {
  const { ledgerId, actor, name, functionalCurrency } = input;
  if (!(await tx.currencies.all()).some((c) => c.code === functionalCurrency)) {
    throw new ValidationError([`functionalCurrency: "${functionalCurrency}" no es una moneda del catálogo`]);
  }

  await tx.ledgers.create({ id: ledgerId, name, functionalCurrency });
  await tx.members.add(actor.userId, "OWNER");
  for (const spec of SYSTEM_ACCOUNT_SPECS) {
    await tx.accounts.create({ id: deps.ids.newId(), kind: spec.kind, name: spec.name, subtype: spec.subtype, systemKey: spec.key, openedAt: SYSTEM_ACCOUNT_OPENED_AT });
  }
  await tx.audit.append({
    actorId: actor.userId,
    action: "LEDGER_CREATED",
    entityType: "ledger",
    entityId: ledgerId,
    after: { name, functionalCurrency },
  });
}

/**
 * Creates a ledger owned by `actor`, with the system accounts every ledger needs. Replaying the same parameters is a
 * no-op (`created: false`); the same id with other parameters is a conflict. The id is natural key, so a replay is only
 * honoured for a member: anyone else learns nothing and changes nothing.
 */
export async function createLedger(deps: UseCaseDeps, input: CreateLedgerInput): Promise<{ ledgerId: string; created: boolean }> {
  const { actor } = input;
  const params = parseInput(schema, input);

  return deps.uow.run({ ledgerId: params.ledgerId, actor, mode: "create" }, async (tx) => {
    const existing = await tx.ledgers.get();
    if (existing) {
      if (!(await tx.members.get(actor.userId))) throw new NotAMemberError(actor.userId, params.ledgerId);
      const same = existing.name === params.name && existing.functional.code === params.functionalCurrency;
      if (!same) throw new IdempotencyConflictError(params.ledgerId);
      return { ledgerId: params.ledgerId, created: false };
    }

    await seedLedgerInTx(tx, deps, { ...params, actor });
    return { ledgerId: params.ledgerId, created: true };
  });
}
