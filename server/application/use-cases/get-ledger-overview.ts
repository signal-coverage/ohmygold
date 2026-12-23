import { z } from "zod";
import { LedgerNotFoundError, NotAMemberError } from "@/server/application/errors";
import type { Actor, LedgerStatus, Role } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";

const schema = z.object({ ledgerId: z.string().min(1), actor: z.object({ userId: z.string().min(1) }) });

export interface LedgerOverview {
  ledger: {
    id: string;
    name: string;
    functionalCurrency: string;
    timezone: string;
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
  currencies: { code: string; kind: "FIAT" | "CRYPTO"; scale: number }[];
  members: { userId: string; role: Role }[];
}

/** What a screen needs to start: the ledger, who the caller is in it, the currencies it can report in and who else is in it. */
export async function getLedgerOverview(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor }): Promise<LedgerOverview> {
  const { ledgerId, actor } = parseInput(schema, input);
  return deps.uow.run({ ledgerId, actor, mode: "read" }, async (tx) => {
    const ledger = await tx.ledgers.get();
    if (!ledger) throw new LedgerNotFoundError(ledgerId);
    const [me, setting, currencies, members] = await Promise.all([tx.members.get(actor.userId), tx.members.displayCurrency(actor.userId), tx.currencies.all(), tx.members.list()]);
    if (!me) throw new NotAMemberError(actor.userId, ledgerId);
    return {
      ledger: {
        id: ledger.id,
        name: ledger.name,
        functionalCurrency: ledger.functional.code,
        timezone: ledger.timezone,
        status: ledger.status,
        ...(ledger.lockedThrough !== undefined && { lockedThrough: ledger.lockedThrough }),
        defaultRateSource: ledger.defaultRateSource,
        rateMaxAgeDays: ledger.rateMaxAgeDays,
      },
      role: me.role,
      displayCurrency: setting ?? ledger.functional.code,
      currencies: currencies.map((c) => ({ code: c.code, kind: c.kind, scale: c.scale })),
      members: members.map((m) => ({ userId: m.userId, role: m.role })),
    };
  });
}
