import { z } from "zod";
import { AccountNotFoundError, StoreInvariantError, ValidationError } from "@/server/application/errors";
import type { Actor, CategoryRecord, OperationRecord } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { categoryOf, localDate, readReport, reportBase, requireOrderedRange } from "@/server/application/use-cases/reports-shared";
import { liveEntries } from "@/server/application/wallet/live-entries";
import { dateOf, type PostedPosting } from "@/server/domain";

const schema = z.object({
  ...reportBase,
  from: localDate.optional(),
  to: localDate.optional(),
  accountId: z.uuid().optional(),
  categoryId: z.uuid().optional(),
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(200).default(50),
});

export interface GetJournalInput {
  ledgerId: string;
  actor: Actor;
  from?: string;
  to?: string;
  accountId?: string;
  /** Only the live movements under this category, as `listCategories` counts them. */
  categoryId?: string;
  /** The `nextCursor` of the previous page. */
  cursor?: string;
  /** 1 to 200, default 50. */
  limit?: number;
  recordedUpTo?: Date;
}

export interface JournalPosting {
  accountId: string;
  accountName: string;
  currency: string;
  /** Debit positive. */
  amount: string;
}

/** One side of a conversion, as a positive amount. */
export interface ConversionSide {
  currency: string;
  amount: string;
}

/** What left one of the person's own accounts and what reached another. A reversal's runs backwards. */
export interface JournalConversion {
  from: ConversionSide;
  to: ConversionSide;
}

export interface JournalItem {
  operationId: string;
  entryId: string;
  seq: number;
  effectiveAt: string;
  recordedAt: string;
  type: string;
  description: string;
  /** The movement's label, a deleted category included. */
  category?: Pick<CategoryRecord, "id" | "name" | "icon" | "colour">;
  kind: "POSTING" | "REVERSAL";
  reversesOperationId?: string;
  supersedesOperationId?: string;
  /** On a conversion and on its reversal. */
  conversion?: JournalConversion;
  postings: JournalPosting[];
}

export interface JournalPage {
  items: JournalItem[];
  /** Absent on the last page. */
  nextCursor?: string;
}

function isConversion(operation: OperationRecord, operations: ReadonlyMap<string, OperationRecord>): boolean {
  const reversed = operation.reversesOperationId === undefined ? undefined : operations.get(operation.reversesOperationId);
  return (reversed ?? operation).type === "CONVERSION";
}

/** The two sides of a conversion entry. The clearing accounts it passes through are not the person's own. */
function conversionOf(postings: readonly PostedPosting[], system: ReadonlySet<string>): JournalConversion | undefined {
  const own = postings.filter((p) => !system.has(p.accountId));
  const given = own.find((p) => p.amount.lessThan(0));
  const received = own.find((p) => p.amount.greaterThan(0));
  if (given === undefined || received === undefined) return undefined;
  return {
    from: { currency: given.currency.code, amount: given.amount.negated().toFixed() },
    to: { currency: received.currency.code, amount: received.amount.toFixed() },
  };
}

/** The journal, newest first by `seq`. Future-dated entries and reversals are listed: this is the record, not a report of "now". */
export async function getJournal(deps: UseCaseDeps, input: GetJournalInput): Promise<JournalPage> {
  const parsed = parseInput(schema, input);
  if (parsed.from !== undefined && parsed.to !== undefined) requireOrderedRange({ from: parsed.from, to: parsed.to });
  let before = Number.POSITIVE_INFINITY;
  if (parsed.cursor !== undefined) {
    before = /^\d+$/.test(parsed.cursor) ? Number(parsed.cursor) : Number.NaN;
    if (!Number.isSafeInteger(before)) throw new ValidationError(["cursor: no es un cursor devuelto por esta consulta"]);
  }

  return readReport(deps, parsed, (ctx) => {
    const names = new Map(ctx.accounts.map((a) => [a.id, a.name]));
    const system = new Set(ctx.accounts.filter((a) => a.isSystem).map((a) => a.id));
    if (parsed.accountId !== undefined && !names.has(parsed.accountId)) throw new AccountNotFoundError(parsed.accountId);

    const entries = parsed.categoryId === undefined ? ctx.entries : liveEntries(ctx.entries).filter((e) => ctx.labels.get(e.operationId) === parsed.categoryId);
    const matching = entries
      .filter((e) => {
        if (e.seq >= before) return false;
        if (parsed.accountId !== undefined && !e.postings.some((p) => p.accountId === parsed.accountId)) return false;
        const date = dateOf(e.effectiveAt);
        return (parsed.from === undefined || date >= parsed.from) && (parsed.to === undefined || date <= parsed.to);
      })
      .sort((a, b) => b.seq - a.seq);

    const page = matching.slice(0, parsed.limit);
    const items = page.map((e): JournalItem => {
      const operation = ctx.operations.get(e.operationId);
      if (!operation) throw new StoreInvariantError(`entry ${e.id} has no operation ${e.operationId}`);
      const category = categoryOf(ctx, e.operationId);
      const conversion = isConversion(operation, ctx.operations) ? conversionOf(e.postings, system) : undefined;
      return {
        operationId: e.operationId,
        entryId: e.id,
        seq: e.seq,
        effectiveAt: e.effectiveAt.toISOString(),
        recordedAt: operation.recordedAt.toISOString(),
        type: operation.type,
        description: operation.description,
        ...(category && { category: { id: category.id, name: category.name, icon: category.icon, colour: category.colour } }),
        kind: e.kind,
        ...(operation.reversesOperationId !== undefined && { reversesOperationId: operation.reversesOperationId }),
        ...(operation.supersedesOperationId !== undefined && { supersedesOperationId: operation.supersedesOperationId }),
        ...(conversion && { conversion }),
        postings: e.postings.map((p) => ({
          accountId: p.accountId,
          accountName: names.get(p.accountId) ?? p.accountId,
          currency: p.currency.code,
          amount: p.amount.toFixed(),
        })),
      };
    });
    const last = page.at(-1);
    return { items, ...(matching.length > page.length && last !== undefined && { nextCursor: String(last.seq) }) };
  });
}
