import { z } from "zod";
import type { CategoryColourKey, CategoryIconKey } from "@/server/application/categories/consts";
import { parsePostCommand, type OperationType, type PostCommand } from "@/server/application/commands";
import { LedgerNotFoundError, StoreInvariantError } from "@/server/application/errors";
import type { AccountInfo, Actor, LedgerTx, OperationRecord } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import type { Figure } from "@/server/application/use-cases/get-wallet-overview";
import { categoryOf, reportBase, type ReportContext } from "@/server/application/use-cases/reports-shared";
import { isCategory, isMoney, takesLabel } from "@/server/application/wallet/accounts";
import { UNTITLED_MOVE } from "@/server/application/wallet/consts";
import { liveEntries } from "@/server/application/wallet/live-entries";
import { reversalDateFor, type LotActivity } from "@/server/application/wallet/reversal-date";
import { d, type PostedEntry } from "@/server/domain";

const schema = z.object({
  ledgerId: reportBase.ledgerId,
  actor: reportBase.actor,
  limit: z.number().int().min(1).max(200).default(30),
});

export type WalletDraft = { accountId: string; categoryId: string; amount: string; note: string } & (
  | { kind: "EXPENSE" | "INCOME" }
  | { kind: "MOVE"; toAccountId: string; received: string }
);

export interface WalletMovement {
  operationId: string;
  type: OperationType;
  /** What was typed, or else the category's name. Never empty. */
  description: string;
  effectiveAt: string;
  /** When it was recorded, only when it takes the place of an earlier version. */
  editedAt?: string;
  direction: "OUT" | "IN" | "MOVE";
  accountName: string;
  toAccountName?: string;
  /** The label's name, or else those of the accounts posted to. */
  categoryName?: string;
  /** Only for a labelled movement, as is the colour. */
  categoryIcon?: CategoryIconKey;
  categoryColour?: CategoryColourKey;
  /** Signed for OUT and IN ("-250"); unsigned for MOVE. */
  amount: string;
  currency: string;
  /** What arrived, for a move between currencies. */
  received?: Figure;
  /** Whether annulling it still lets it be entered again with its date. */
  keepsDate: boolean;
  /** Only for what the quick-entry panel can hold. */
  draft?: WalletDraft;
}

export interface GetWalletMovementsInput {
  ledgerId: string;
  actor: Actor;
  /** 1 to 200, default 30. */
  limit?: number;
}

interface Books extends Pick<ReportContext, "categories" | "labels"> {
  accounts: ReadonlyMap<string, AccountInfo>;
  functional: string;
}

interface LiveOperation {
  operation: OperationRecord;
  entry: PostedEntry;
}

/**
 * The live movements, newest first by their date. Among those of one date the order is that of their first record, so an
 * edited movement keeps its place.
 */
export async function getWalletMovements(deps: UseCaseDeps, input: GetWalletMovementsInput): Promise<{ items: WalletMovement[]; hasMore: boolean }> {
  const { ledgerId, actor, limit } = parseInput(schema, input);
  return deps.uow.run(
    { ledgerId, actor, mode: "read" },
    async (tx) => {
      const ledger = await tx.ledgers.get();
      if (!ledger) throw new LedgerNotFoundError(ledgerId);
      const [accounts, entries, operations, categories, labels] = await Promise.all([
        tx.accounts.info(),
        tx.entries.all(),
        tx.operations.all(),
        tx.categories.all(),
        tx.categories.labels(),
      ]);
      const books: Books = {
        accounts: new Map(accounts.map((a) => [a.id, a])),
        categories: new Map(categories.map((c) => [c.id, c])),
        labels,
        functional: ledger.functional.code,
      };

      const byId = new Map(operations.map((o) => [o.id, o]));
      const live = liveEntries(entries)
        .map((entry): LiveOperation => {
          const operation = byId.get(entry.operationId);
          if (!operation) throw new StoreInvariantError(`entry ${entry.id} has no operation ${entry.operationId}`);
          return { operation, entry };
        })
        .sort(newestFirst);

      const activity = lotActivityOnce(tx, books);
      const items: WalletMovement[] = [];
      for (const found of live.slice(0, limit)) {
        const keepsDate = (await reversalDateFor(activity, ledger, found.entry)) !== undefined;
        items.push(movementOf(books, found, keepsDate));
      }
      return { items, hasMore: live.length > limit };
    },
    { isolation: "REPEATABLE_READ_READ_ONLY" },
  );
}

/**
 * When lots last moved, read once per account and currency: many movements share them, and each read is a round trip to the
 * database. Only an asset holds lots, so no other account is asked about.
 */
function lotActivityOnce(tx: LedgerTx, books: Books): LotActivity {
  const read = new Map<string, Promise<Date | null>>();
  return {
    lots: {
      lastActivity(accountId, currency) {
        if (accountOf(books, accountId).kind !== "ASSET") return Promise.resolve(null);
        const key = `${accountId} ${currency}`;
        const latest = read.get(key) ?? tx.lots.lastActivity(accountId, currency);
        read.set(key, latest);
        return latest;
      },
    },
  };
}

const firstRecorded = (operation: OperationRecord): number => (operation.originalRecordedAt ?? operation.recordedAt).getTime();

function newestFirst(a: LiveOperation, b: LiveOperation): number {
  return b.entry.effectiveAt.getTime() - a.entry.effectiveAt.getTime() || firstRecorded(b.operation) - firstRecorded(a.operation) || b.entry.seq - a.entry.seq;
}

function accountOf(books: Books, id: string): AccountInfo {
  const account = books.accounts.get(id);
  if (!account) throw new StoreInvariantError(`an operation names unknown account ${id}`);
  return account;
}

function movementOf(books: Books, { operation, entry }: LiveOperation, keepsDate: boolean): WalletMovement {
  // The stored payload is the validated command without its key; parsing it again gives the typed command back.
  const command = parsePostCommand({ ...(operation.payload as Record<string, unknown>), idempotencyKey: operation.idempotencyKey });
  const figures = figuresOf(books, command, entry);
  const label = categoryOf(books, operation.id);
  const draft = label && draftOf(books, command, label.id, operation.description);
  return {
    operationId: operation.id,
    type: command.type,
    // Only a move can be left with neither: whatever else has no category still has the account it was posted to.
    description: operation.description || (label?.name ?? figures.categoryName ?? UNTITLED_MOVE),
    effectiveAt: entry.effectiveAt.toISOString(),
    ...(operation.supersedesOperationId !== undefined && { editedAt: operation.recordedAt.toISOString() }),
    ...figures,
    ...(label && { categoryName: label.name, categoryIcon: label.icon, categoryColour: label.colour }),
    keepsDate,
    ...(draft !== undefined && { draft }),
  };
}

type Figures = Pick<WalletMovement, "direction" | "accountName" | "toAccountName" | "categoryName" | "amount" | "currency" | "received">;

/**
 * A move shows what left the one account for the other, its fee aside (that is spending of its own). Anything else shows
 * what the account gained or lost.
 */
function figuresOf(books: Books, command: PostCommand, entry: PostedEntry): Figures {
  const name = (id: string) => accountOf(books, id).name;
  const move = (fromId: string, toId: string, sent: Figure): Figures => ({
    direction: "MOVE",
    accountName: name(fromId),
    toAccountName: name(toId),
    amount: sent.amount,
    currency: sent.currency,
  });
  const change = (accountId: string, lines: readonly { accountId: string }[] = []): Figures => {
    const postings = entry.postings.filter((p) => p.accountId === accountId);
    const [first] = postings;
    if (!first) throw new StoreInvariantError(`entry ${entry.id} has no posting on account ${accountId}`);
    const net = postings.reduce((sum, p) => sum.plus(p.amount), d("0"));
    return {
      direction: net.isNegative() ? "OUT" : "IN",
      accountName: name(accountId),
      ...(lines.length > 0 && { categoryName: [...new Set(lines.map((l) => name(l.accountId)))].join(", ") }),
      amount: net.toFixed(),
      currency: first.currency.code,
    };
  };

  switch (command.type) {
    case "TRANSFER":
      return move(command.fromAccountId, command.toAccountId, command.amount);
    case "CONVERSION":
      return { ...move(command.fromAccountId, command.toAccountId, command.from), received: command.to };
    case "EXPENSE":
      return change(command.assetAccountId, command.lines);
    case "INCOME":
      return change(command.assetAccountId, command.incomeLines);
    case "OPENING_BALANCE":
    case "ADJUSTMENT":
      return change(command.accountId);
  }
}

/**
 * For a labelled movement only. The panel holds one line and no deductions, or a move with no fee, between accounts it
 * offers, with the functional currency on at least one side of an exchange. A line on fees, taxes or interest stays where
 * it is: saving from the panel would move it.
 */
function draftOf(books: Books, command: PostCommand, categoryId: string, note: string): WalletDraft | undefined {
  const holdsMoney = (id: string) => isMoney(accountOf(books, id));

  const categorized = (kind: "EXPENSE" | "INCOME", accountId: string, lines: readonly { accountId: string; amount: Figure }[]): WalletDraft | undefined => {
    const [line, ...rest] = lines;
    if (!line || rest.length > 0) return undefined;
    const posted = accountOf(books, line.accountId);
    if (!holdsMoney(accountId) || !isCategory(posted) || !takesLabel(posted)) return undefined;
    return { kind, accountId, categoryId, amount: line.amount.amount, note };
  };
  const moved = (accountId: string, toAccountId: string, amount: string, received: string): WalletDraft | undefined =>
    holdsMoney(accountId) && holdsMoney(toAccountId) ? { kind: "MOVE", accountId, toAccountId, categoryId, amount, received, note } : undefined;

  switch (command.type) {
    case "EXPENSE":
      return categorized("EXPENSE", command.assetAccountId, command.lines);
    case "INCOME":
      return command.deductionLines ? undefined : categorized("INCOME", command.assetAccountId, command.incomeLines);
    case "TRANSFER":
      return command.fee ? undefined : moved(command.fromAccountId, command.toAccountId, command.amount.amount, "");
    case "CONVERSION": {
      const exchangesFunctional = command.from.currency === books.functional || command.to.currency === books.functional;
      return command.fee || !exchangesFunctional ? undefined : moved(command.fromAccountId, command.toAccountId, command.from.amount, command.to.amount);
    }
    default:
      return undefined;
  }
}
