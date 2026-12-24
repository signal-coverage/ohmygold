import { z } from "zod";
import { commandPayload, parsePostCommand, positiveDecimal, type PostCommand } from "@/server/application/commands";
import { DAY_MS, type DuplicateWarning } from "@/server/application/context";
import { AccountHasMovementsError, IdempotencyConflictError, LedgerNotFoundError, OperationNotFoundError, StoreInvariantError, ValidationError } from "@/server/application/errors";
import type { AccountInfo, Actor, LedgerRecord, LedgerTx, OperationRecord } from "@/server/application/ports";
import { correctInTx } from "@/server/application/use-cases/correct-operation";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { findReplay } from "@/server/application/use-cases/post-in-tx";
import { postAuditedInTx } from "@/server/application/use-cases/post-operation";
import { SYSTEM_KEYS } from "@/server/application/system-keys";
import { isMoney } from "@/server/application/wallet/accounts";
import { OPENING_DESCRIPTION, WALLET_REASONS } from "@/server/application/wallet/consts";
import { liveEntries } from "@/server/application/wallet/live-entries";
import { reversalDateFor } from "@/server/application/wallet/reversal-date";
import { RateNotFoundError, d, peekFifoCost, roundHalfEven, type Decimal, type Lot } from "@/server/domain";

const RATE_SCALE = 18;

const keyed = { idempotencyKey: z.string().min(1).max(200) };
const dated = {
  ...keyed,
  /** The movement this one takes the place of. */
  replaces: z.uuid().optional(),
  accountId: z.uuid(),
  amount: positiveDecimal,
  /** Stays text: the router parses with this schema and the use case parses again. */
  at: z.iso.datetime(),
  note: z.string().trim().max(500),
};

/** Amounts are in the currency of `accountId`; a `rate` is what one unit of that currency is worth in the functional one. */
export const walletMovementSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...dated, kind: z.literal("EXPENSE"), categoryId: z.uuid() }),
  z.strictObject({ ...dated, kind: z.literal("INCOME"), categoryId: z.uuid(), rate: positiveDecimal.optional() }),
  z.strictObject({ ...dated, kind: z.literal("MOVE"), toAccountId: z.uuid(), categoryId: z.uuid(), received: positiveDecimal.optional() }),
  z.strictObject({ ...keyed, kind: z.literal("OPENING"), accountId: z.uuid(), amount: positiveDecimal, rate: positiveDecimal.optional() }),
]);

export type WalletMovementInput = z.input<typeof walletMovementSchema>;
type WalletMovement = z.output<typeof walletMovementSchema>;
type Movement<K extends WalletMovement["kind"]> = Extract<WalletMovement, { kind: K }>;
type RateOverride = NonNullable<PostCommand["rateOverrides"]>[number];

export interface RecordWalletMovementInput {
  ledgerId: string;
  actor: Actor;
  /** Untrusted; see `walletMovementSchema`. */
  movement: unknown;
}

export interface RecordWalletMovementResult {
  operationId: string;
  replayed: boolean;
  /** Possible duplicates of a new movement. Always empty for an edit, which would match the version it replaces. */
  warnings: DuplicateWarning[];
}

/** Records a movement of the wallet, or edits one, supplying the rate the engine needs for any currency but the functional one. */
export async function recordWalletMovement(deps: UseCaseDeps, input: RecordWalletMovementInput): Promise<RecordWalletMovementResult> {
  const movement = parseInput(walletMovementSchema, input.movement);
  const { ledgerId, actor } = input;
  const { idempotencyKey } = movement;
  const replaces = movement.kind === "OPENING" ? undefined : movement.replaces;
  // Every other movement is filed under a category, which the write path checks against the type it turns out to be.
  const categoryId = movement.kind === "OPENING" ? undefined : movement.categoryId;

  return deps.uow.run({ ledgerId, actor, mode: "write" }, async (tx) => {
    const ledger = await tx.ledgers.get();
    if (!ledger) throw new LedgerNotFoundError(ledgerId);

    if (replaces !== undefined) {
      const replaced = await tx.operations.get(replaces);
      const entry = await tx.entries.forOperation(replaces);
      if (!replaced || !entry) throw new OperationNotFoundError(replaces);
      const reverseAt = await reversalDateFor(tx, ledger, entry);
      const { operationId, replayed } = await correctInTx(tx, deps, {
        ledger,
        actor,
        operationId: replaces,
        reason: WALLET_REASONS.edit,
        idempotencyKey,
        ...(categoryId !== undefined && { categoryId }),
        ...(reverseAt !== undefined && { reverseAt }),
        build: (prior) => commandOf({ tx, ledger, prior, replaced }, movement),
      });
      return { operationId, replayed, warnings: [] };
    }

    const prior = await tx.operations.byIdempotencyKey(idempotencyKey);
    const command = await commandOf({ tx, ledger, prior, replaced: null }, movement);
    if (prior) {
      await findReplay(tx, idempotencyKey, commandPayload(command), categoryId);
      // The same movement, but recorded as an edit of another one: not this request.
      if (prior.supersedesOperationId !== undefined) throw new IdempotencyConflictError(idempotencyKey);
      return { operationId: prior.id, replayed: true, warnings: [] };
    }
    // After the replay check: the request that set the balance is not refused for having done so.
    if (movement.kind === "OPENING") await requireNoMovements(tx, movement.accountId);
    const { operationId, warnings } = await postAuditedInTx(tx, deps, { ledger, actor, command, ...(categoryId !== undefined && { categoryId }) });
    return { operationId, replayed: false, warnings };
  });
}

/** A second opening balance would double the account's money. "Live" is what the home goes by to offer one. */
async function requireNoMovements(tx: LedgerTx, accountId: string): Promise<void> {
  const live = liveEntries(await tx.entries.all());
  if (live.some((entry) => entry.postings.some((p) => p.accountId === accountId))) throw new AccountHasMovementsError(accountId);
}

interface Books {
  tx: LedgerTx;
  ledger: LedgerRecord;
  /** What the idempotency key already produced. Its rates are reused: the books may give others by now. */
  prior: OperationRecord | null;
  /** The operation being edited; by the time the command is built it is reversed, unless this is a replay. */
  replaced: OperationRecord | null;
}

async function commandOf(books: Books, movement: WalletMovement): Promise<PostCommand> {
  const { tx, ledger, replaced } = books;
  const functional = ledger.functional.code;
  const accounts = new Map((await tx.accounts.info()).map((a) => [a.id, a]));
  const from = moneyAccount(accounts, "accountId", movement.accountId);
  const amount = { currency: from.currency, amount: movement.amount };

  if (movement.kind === "OPENING") {
    const cost = from.currency === functional ? undefined : openingCost(ledger, movement);
    return parsePostCommand({
      type: "OPENING_BALANCE",
      idempotencyKey: movement.idempotencyKey,
      effectiveAt: `${from.openedAt}T00:00:00.000Z`,
      description: OPENING_DESCRIPTION,
      accountId: from.id,
      amount,
      ...(cost !== undefined && { cost: { kind: "EXPLICIT", functional: { currency: functional, amount: cost } } }),
    });
  }

  const common = {
    idempotencyKey: movement.idempotencyKey,
    effectiveAt: movement.at,
    // The external reference is not carried over: it is unique in the ledger for good, so it stays with the replaced version.
    ...(replaced?.evidenceRef !== undefined && { evidenceRef: replaced.evidenceRef }),
  };

  if (movement.kind === "MOVE") {
    const to = moneyAccount(accounts, "toAccountId", movement.toAccountId);
    const move = { ...common, description: movement.note, fromAccountId: from.id, toAccountId: to.id };
    if (from.currency === to.currency) return parsePostCommand({ ...move, type: "TRANSFER", amount });
    if (from.currency !== functional && to.currency !== functional) {
      throw new ValidationError([`toAccountId: para cambiar ${from.currency} por ${to.currency} use Nueva operación`]);
    }
    if (movement.received === undefined) throw new ValidationError([`received: indique cuánto recibió en ${to.currency}`]);
    return parsePostCommand({ ...move, type: "CONVERSION", from: amount, to: { currency: to.currency, amount: movement.received } });
  }

  const lines = [{ accountId: await booksAccount(tx, movement.kind === "EXPENSE" ? SYSTEM_KEYS.expenses : SYSTEM_KEYS.income), amount }];
  const rateOverrides = from.currency === functional ? undefined : await ratesFor(books, movement, from.currency);
  return parsePostCommand({
    ...common,
    type: movement.kind,
    description: movement.note,
    assetAccountId: from.id,
    ...(movement.kind === "EXPENSE" ? { lines } : { incomeLines: lines }),
    ...(rateOverrides !== undefined && { rateOverrides }),
  });
}

/** One of the accounts every ledger owns. */
async function booksAccount(tx: LedgerTx, key: string): Promise<string> {
  const id = (await tx.accounts.systemKeys()).get(key);
  if (id === undefined) throw new StoreInvariantError(`the ledger has no system account "${key}"`);
  return id;
}

function moneyAccount(accounts: ReadonlyMap<string, AccountInfo>, field: string, id: string): AccountInfo & { currency: string } {
  const account = accounts.get(id);
  if (!account || !isMoney(account) || account.currency === undefined) throw new ValidationError([`${field}: debe ser una cuenta con dinero de este libro`]);
  return { ...account, currency: account.currency };
}

function openingCost(ledger: LedgerRecord, { amount, rate }: Movement<"OPENING">): string {
  if (rate === undefined) throw new ValidationError(["rate: un saldo inicial en otra moneda necesita el valor del cambio"]);
  const cost = roundHalfEven(d(amount).times(rate), ledger.functional.scale);
  requireValue(cost, ledger);
  return cost.toFixed();
}

/** An amount so small that it rounds to nothing in the functional currency cannot be costed. */
function requireValue(value: Decimal, ledger: LedgerRecord): void {
  if (!value.greaterThan(0)) throw new ValidationError([`amount: el importe es demasiado chico para valuarlo en ${ledger.functional.code}`]);
}

/** The override that values the movement. A stated rate is part of the request, so it counts on a replay too; a derived one is reused. */
async function ratesFor(books: Books, movement: Movement<"EXPENSE" | "INCOME">, currency: string): Promise<RateOverride[] | undefined> {
  const { ledger, prior } = books;
  const override = (rate: Decimal | string, reason: string): RateOverride[] => [{ base: currency, quote: ledger.functional.code, rate: d(rate).toFixed(), reason }];
  if (movement.kind === "INCOME" && movement.rate !== undefined) return override(movement.rate, WALLET_REASONS.stated);
  if (prior) return overridesOf(prior);
  if (movement.kind === "EXPENSE") return override(await expenseRate(books, movement, currency), WALLET_REASONS.expenseCost);
  const { rate, reason } = await incomeRate(books, movement, currency);
  return override(rate, reason);
}

const overridesOf = (operation: OperationRecord): RateOverride[] | undefined => (operation.payload as { rateOverrides?: RateOverride[] }).rateOverrides;

/** What the dollars being spent cost, per dollar: valued at it, the expense has no exchange gain or loss. */
async function expenseRate({ tx, ledger }: Books, movement: Movement<"EXPENSE">, currency: string): Promise<Decimal> {
  const amount = d(movement.amount);
  const cost = peekFifoCost(await tx.lots.all(), movement.accountId, currency, amount, ledger.functional, new Date(movement.at));
  requireValue(cost, ledger);
  return roundHalfEven(cost.dividedBy(amount), RATE_SCALE);
}

/** The rate the edited movement had, else that of the latest exchange, else the cost of the latest dollars still held. */
async function incomeRate({ tx, ledger, replaced }: Books, movement: Movement<"INCOME">, currency: string): Promise<{ rate: Decimal | string; reason: string }> {
  const functional = ledger.functional.code;
  if (replaced) {
    const kept = overridesOf(replaced)?.find((o) => o.base === currency && o.quote === functional);
    if (kept) return kept;
    // Valued from the rate table or by an exchange: the posting says at how much.
    const posted = (await tx.entries.forOperation(replaced.id))?.postings.find((p) => p.currency.code === currency);
    if (posted) return { rate: posted.rate.rate, reason: WALLET_REASONS.stated };
  }

  const exchanges = liveEntries(await tx.entries.all()).flatMap((entry) => {
    const leg = entry.postings.find((p) => p.currency.code === currency && p.rate.source === "EXECUTED");
    return leg ? [{ at: entry.effectiveAt.getTime(), seq: entry.seq, rate: leg.rate.rate }] : [];
  });
  const [exchange] = exchanges.sort((a, b) => b.at - a.at || b.seq - a.seq);
  if (exchange) return { rate: exchange.rate, reason: WALLET_REASONS.lastExchange };

  const held = (lot: Lot) => lot.currency === currency && !lot.voided && lot.qtyRemaining.greaterThan(0) && lot.unitCostFunctional.greaterThan(0);
  const [lot] = (await tx.lots.all()).filter(held).sort((a, b) => b.acquiredAt.getTime() - a.acquiredAt.getTime() || (a.id < b.id ? 1 : -1));
  if (lot) return { rate: lot.unitCostFunctional, reason: WALLET_REASONS.lotCost };

  throw new RateNotFoundError({ base: currency, quote: functional, at: new Date(movement.at), source: ledger.defaultRateSource, maxAgeMs: ledger.rateMaxAgeDays * DAY_MS });
}
