import { holdingAccounts } from "@/lib/accounts/options";
import type { Account } from "@/lib/accounts/types";
import { formSchema, type Checker, type Scaled } from "@/lib/forms/checker";
import { parseAmountInput, toInputText } from "@/lib/format";
import type { WalletMovement } from "@/lib/wallet/types";
import type { CategoryType } from "@/server/application/categories/consts";
import type { CategoryListItem } from "@/server/application/use-cases/list-categories";
import { d, roundHalfEven } from "@/server/domain/money/decimal";
import { EMPTY_VALUES, NOTE_MAX } from "./consts";
import type { Book, Exchange, QuickEntryCommand, QuickEntryTab, QuickEntryValues, ReceivedInput } from "./types";

/** More than any currency has: the field's own check says whether a figure has too many decimals. */
const ANY_SCALE = 18;

/** An instant moved to another day of the books, at its own time of day. On its own day it is left exactly as written. */
export function onDay(instant: string, date?: string): string {
  if (date === undefined) return instant;
  const exact = new Date(instant).toISOString();
  return exact.startsWith(date) ? instant : `${date}${exact.slice(10)}`;
}

/** What arrives in a move between currencies, as plain decimal text. Empty while the figures give nothing. */
export function receivedFor({ amount, rate, fromIsFunctional, scale }: ReceivedInput): string {
  const sent = parseAmountInput(amount, ANY_SCALE);
  const price = parseAmountInput(rate, ANY_SCALE);
  if (!sent.ok || !price.ok || d(price.value).isZero()) return "";
  const exact = fromIsFunctional ? d(sent.value).dividedBy(price.value) : d(sent.value).times(price.value);
  const received = roundHalfEven(exact, scale);
  return received.isZero() ? "" : received.toFixed();
}

export function currencyOf(accountId: string | null, book: Book): Scaled | undefined {
  const code = book.accounts.find((a) => a.id === accountId)?.currency;
  return book.currencies.find((c) => c.code === code);
}

export function moneyAccounts(book: Book): Account[] {
  return holdingAccounts(book.accounts, ["ASSET"]);
}

/** Where money can go from an account: the same currency or the functional one, and anywhere from the functional one. */
export function destinations(fromId: string | null, book: Book): Account[] {
  const from = currencyOf(fromId, book)?.code;
  return moneyAccounts(book).filter((a) => a.id !== fromId && (from === undefined || from === book.functional || a.currency === from || a.currency === book.functional));
}

/** The currencies of a move from one to another; undefined while there is nothing to exchange. */
export function exchangeOf({ accountId, toAccountId }: QuickEntryValues, book: Book): Exchange | undefined {
  const from = currencyOf(accountId, book);
  const to = currencyOf(toAccountId, book);
  if (from === undefined || to === undefined || from.code === to.code) return undefined;
  return { from, to, foreign: from.code === book.functional ? to.code : from.code };
}

/** What the "received" field shows: what was typed, or else what the rate gives. */
export function receivedText(values: QuickEntryValues, exchange: Exchange, book: Book): string {
  if (values.received !== null) return values.received;
  return toInputText(receivedFor({ amount: values.amount, rate: values.rate, fromIsFunctional: exchange.from.code === book.functional, scale: exchange.to.scale }));
}

/** The currency whose rate an income asks for: the one the server said it has none for. */
export function askedRate({ accountId, rateAskedFor }: QuickEntryValues, book: Book): string | undefined {
  const currency = currencyOf(accountId, book)?.code;
  return currency !== undefined && currency !== book.functional && currency === rateAskedFor ? currency : undefined;
}

/** The foreign currency, if any, of the two sides of the draft: what a typed rate is the price of. */
export function foreignCurrency({ accountId, toAccountId }: QuickEntryValues, book: Book): string | undefined {
  return [accountId, toAccountId].map((id) => currencyOf(id, book)?.code).find((code) => code !== undefined && code !== book.functional);
}

/** The list a tab takes its category from. A move has none until both accounts say whether it changes currency. */
export function categoryTypeOf(tab: QuickEntryTab, { accountId, toAccountId }: QuickEntryValues, book: Book): CategoryType | undefined {
  if (tab !== "MOVE") return tab;
  const from = currencyOf(accountId, book);
  const to = currencyOf(toAccountId, book);
  if (from === undefined || to === undefined) return undefined;
  return from.code === to.code ? "TRANSFER" : "CONVERSION";
}

export function categoriesFor(type: CategoryType | undefined, book: Book): CategoryListItem[] {
  return book.categories.filter((category) => category.type === type);
}

export function draftValues(draft: NonNullable<WalletMovement["draft"]>): QuickEntryValues {
  const shared = { ...EMPTY_VALUES, accountId: draft.accountId, categoryId: draft.categoryId, amount: toInputText(draft.amount), note: draft.note };
  if (draft.kind !== "MOVE") return shared;
  return { ...shared, toAccountId: draft.toAccountId, received: draft.received === "" ? null : toInputText(draft.received) };
}

const ids = (items: readonly { id: string }[]) => items.map((item) => item.id);

/** `1.250,50` as the API takes it, without the zeros that say nothing: `1250.5`. */
const plain = (value: string) => (value === "" ? "" : d(value).toFixed());

/** The figure a typed amount says, however it is written. What says none stays as it is. */
function figureOf(text: string | null): string | null {
  const parsed = text === null ? undefined : parseAmountInput(text, ANY_SCALE);
  return parsed?.ok ? plain(parsed.value) : text;
}

/**
 * Whether the category is the one thing that differs from a draft. Only what the draft's kind shows counts: the tabs share
 * the values, so another one may have left some behind.
 */
export function onlyCategoryChanged(values: QuickEntryValues, draft: NonNullable<WalletMovement["draft"]>): boolean {
  const saved = draftValues(draft);
  return (
    values.categoryId !== saved.categoryId &&
    values.accountId === saved.accountId &&
    values.date === saved.date &&
    values.note.trim() === saved.note.trim() &&
    figureOf(values.amount) === figureOf(saved.amount) &&
    (draft.kind !== "MOVE" || (values.toAccountId === saved.toAccountId && figureOf(values.received) === figureOf(saved.received)))
  );
}

/** Whether a new label is all that saving the edit of a movement takes: it keeps its kind, and only its category changes. */
export function isRelabel(edited: WalletMovement, values: QuickEntryValues, { date, movement }: QuickEntryCommand): boolean {
  if (edited.draft === undefined || movement.kind !== edited.draft.kind) return false;
  const read: QuickEntryValues = {
    ...values,
    // A day that was put back, and what arrives as worked out from a rate, count as they read.
    date: onDay(edited.effectiveAt, date) === edited.effectiveAt ? null : values.date,
    ...(movement.kind === "MOVE" && movement.received !== undefined && { received: toInputText(movement.received) }),
  };
  return onlyCategoryChanged(read, edited.draft);
}

/** Turns the draft of a tab into the movement the API takes. */
export function commandSchema(tab: QuickEntryTab, book: Book) {
  return formSchema<QuickEntryValues, QuickEntryCommand>((values, check) => {
    const accountId = check.choice("accountId", values.accountId, ids(moneyAccounts(book)), "Elija una cuenta.");
    // Without an account the submit has already failed; this only lets the amount be checked too.
    const currency = currencyOf(values.accountId, book) ?? { code: book.functional, scale: ANY_SCALE };
    const amount = plain(check.positiveAmount("amount", values.amount, currency));
    const note = values.note.trim();
    if (note.length > NOTE_MAX) check.fail("note", `Use como máximo ${NOTE_MAX} caracteres.`);
    const date = values.date === null ? undefined : check.localDate("date", values.date);
    const offered = categoriesFor(categoryTypeOf(tab, values, book), book);
    const categoryId = check.choice("categoryId", values.categoryId, ids(offered), "Elija una categoría.");
    const shared = { accountId, categoryId, amount, note };
    const command = (movement: QuickEntryCommand["movement"]): QuickEntryCommand => ({ ...(date !== undefined && { date }), movement });

    if (tab === "MOVE") {
      const toAccountId = check.choice("toAccountId", values.toAccountId, ids(destinations(values.accountId, book)), "Elija la cuenta de destino.");
      const received = receivedOf(values, book, check);
      return command({ ...shared, kind: "MOVE", toAccountId, ...(received !== undefined && { received }) });
    }
    if (tab === "EXPENSE") return command({ ...shared, kind: "EXPENSE" });
    const rate = askedRate(values, book) === undefined ? undefined : plain(check.rate("rate", values.rate));
    return command({ ...shared, kind: "INCOME", ...(rate !== undefined && { rate }) });
  });
}

function receivedOf(values: QuickEntryValues, book: Book, check: Checker<QuickEntryValues>): string | undefined {
  const exchange = exchangeOf(values, book);
  if (exchange === undefined) return undefined;
  const text = receivedText(values, exchange, book);
  if (values.received !== null || text !== "") return plain(check.positiveAmount("received", text, exchange.to));
  // Nothing typed and nothing worked out: for want of a rate, or else of an amount, which has its own message.
  if (check.rate("rate", values.rate) !== "") check.fail("received", "Indique cuánto recibió.");
  return "";
}
