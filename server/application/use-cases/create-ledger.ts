import { z } from "zod";
import { IdempotencyConflictError, NotAMemberError, ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { SYSTEM_ACCOUNT_OPENED_AT, SYSTEM_ACCOUNT_SPECS } from "@/server/application/system-keys";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { InvalidTimezoneError, toLocalDate } from "@/server/domain";

export function isKnownTimezone(timezone: string): boolean {
  try {
    toLocalDate(new Date(0), timezone);
    return true;
  } catch (error) {
    if (error instanceof InvalidTimezoneError) return false;
    throw error;
  }
}

const schema = z.object({
  ledgerId: z.uuid(),
  name: z.string().trim().min(1, "must not be blank").max(120),
  functionalCurrency: z.string().trim().min(1),
  timezone: z.string().trim().min(1).refine(isKnownTimezone, "unknown IANA timezone"),
});

export interface CreateLedgerInput {
  /** Chosen by the client: it is the idempotency key of the creation. */
  ledgerId: string;
  name: string;
  /** Code of a system catalog currency. */
  functionalCurrency: string;
  /** IANA timezone; dates of the ledger are local to it (R17). */
  timezone: string;
  actor: Actor;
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
      const same = existing.name === params.name && existing.functional.code === params.functionalCurrency && existing.timezone === params.timezone;
      if (!same) throw new IdempotencyConflictError(params.ledgerId);
      return { ledgerId: params.ledgerId, created: false };
    }

    if (!(await tx.currencies.all()).some((c) => c.code === params.functionalCurrency)) {
      throw new ValidationError([`functionalCurrency: "${params.functionalCurrency}" is not a catalog currency`]);
    }

    await tx.ledgers.create({ id: params.ledgerId, name: params.name, functionalCurrency: params.functionalCurrency, timezone: params.timezone });
    await tx.members.add(actor.userId, "OWNER");
    for (const spec of SYSTEM_ACCOUNT_SPECS) {
      await tx.accounts.create({ id: deps.ids.newId(), kind: spec.kind, name: spec.name, subtype: spec.subtype, systemKey: spec.key, openedAt: SYSTEM_ACCOUNT_OPENED_AT });
    }
    await tx.audit.append({
      actorId: actor.userId,
      action: "LEDGER_CREATED",
      entityType: "ledger",
      entityId: params.ledgerId,
      after: { name: params.name, functionalCurrency: params.functionalCurrency, timezone: params.timezone },
    });
    return { ledgerId: params.ledgerId, created: true };
  });
}
