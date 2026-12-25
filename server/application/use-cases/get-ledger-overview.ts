import { z } from "zod";
import { LedgerNotFoundError, NotAMemberError } from "@/server/application/errors";
import type { Actor, LedgerStatus, Role } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { movementsByCurrency, orderByUse } from "@/server/application/wallet/currency-order";

const schema = z.object({ ledgerId: z.uuid(), actor: z.object({ userId: z.string().min(1) }) });

export interface LedgerOverview {
  ledger: {
    id: string;
    name: string;
    functionalCurrency: string;
    status: LedgerStatus;
    /** Local date `YYYY-MM-DD`. */
    lockedThrough?: string;
    defaultRateSource: string;
    rateMaxAgeDays: number;
  };
  /** The caller's role. */
  role: Role;
  /** The caller's saved display currency, else the functional currency. */
  displayCurrency: string;
  /** FIAT before CRYPTO, the most moved first in each, ties by code: every picker lists them so. */
  currencies: { code: string; kind: "FIAT" | "CRYPTO"; scale: number }[];
  members: { userId: string; role: Role }[];
}

/** What a screen needs to start: the ledger, who the caller is in it, the currencies it can report in and who else is in it. */
export async function getLedgerOverview(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor }): Promise<LedgerOverview> {
  const { ledgerId, actor } = parseInput(schema, input);
  return deps.uow.run({ ledgerId, actor, mode: "read" }, async (tx) => {
    const ledger = await tx.ledgers.get();
    if (!ledger) throw new LedgerNotFoundError(ledgerId);
    const [me, setting, currencies, members, entries] = await Promise.all([tx.members.get(actor.userId), tx.members.displayCurrency(actor.userId), tx.currencies.all(), tx.members.list(), tx.entries.all()]);
    if (!me) throw new NotAMemberError(actor.userId, ledgerId);
    return {
      ledger: {
        id: ledger.id,
        name: ledger.name,
        functionalCurrency: ledger.functional.code,
        status: ledger.status,
        ...(ledger.lockedThrough !== undefined && { lockedThrough: ledger.lockedThrough }),
        defaultRateSource: ledger.defaultRateSource,
        rateMaxAgeDays: ledger.rateMaxAgeDays,
      },
      role: me.role,
      displayCurrency: setting ?? ledger.functional.code,
      currencies: orderByUse(currencies, movementsByCurrency(entries)).map((c) => ({ code: c.code, kind: c.kind, scale: c.scale })),
      members: members.map((m) => ({ userId: m.userId, role: m.role })),
    };
  });
}
