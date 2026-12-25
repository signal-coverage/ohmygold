import { holdingAccounts } from "@/lib/accounts/options";
import type { Account } from "@/lib/accounts/types";
import { formSchema, type Checker, type Scaled } from "@/lib/forms/checker";
import { conversionRateText, figureOf, parseAmountInput, toInputText } from "@/lib/format";
import type { WalletMovement } from "@/lib/wallet/types";
import type { CategoryType } from "@/server/application/categories/consts";
import type { CategoryListItem } from "@/server/application/use-cases/list-categories";
import { d } from "@/server/domain/money/decimal";
import { EMPTY_VALUES, NOTE_MAX } from "./consts";
import type { Book, Exchange, MoveTab, QuickEntryCommand, QuickEntryTab, QuickEntryValues } from "./types";

/** More than any currency has: the field's own check says whether a figure has too many decimals. */
const ANY_SCALE = 18;

/** An instant moved to another day of the books, at its own time of day. On its own day it is left exactly as written. */
export function onDay(instant: string, date?: string): string {
  if (date === undefined) return instant;
  const exact = new Date(instant).toISOString();
  return exact.startsWith(date) ? instant : `${date}${exact.slice(10)}`;
}

export function currencyOf(accountId: string | null, book: Book): Scaled | undefined {
  const code = book.accounts.find((a) => a.id === accountId)?.currency;
  return book.currencies.find((c) => c.code === code);
}

export function moneyAccounts(book: Book): Account[] {
  return holdingAccounts(book.accounts, ["ASSET"]);
}

export function isMoveTab(tab: QuickEntryTab): tab is MoveTab {
  return tab === "TRANSFER" || tab === "CONVERSION";
}

/** The tab that holds a movement: a move is a transfer or a conversion, as it was recorded. */
export function tabOf({ type }: WalletMovement, { kind }: NonNullable<WalletMovement["draft"]>): QuickEntryTab {
  if (kind !== "MOVE") return kind;
  return type === "CONVERSION" ? "CONVERSION" : "TRANSFER";
}

/** A transfer stays in one currency. A conversion changes it. */
function reaches(tab: MoveTab, from: Account, to: Account): boolean {
  if (from.id === to.id) return false;
  return (from.currency === to.currency) === (tab === "TRANSFER");
}

/** Where money can go from an account. While none is chosen, wherever it could go from any of them. */
export function destinations(tab: MoveTab, fromId: string | null, book: Book): Account[] {
  const money = moneyAccounts(book);
  const from = book.accounts.find((a) => a.id === fromId);
  const origins = from === undefined ? money : [from];
  return money.filter((to) => origins.some((origin) => reaches(tab, origin, to)));
}

/** Why there is no destination to choose, for when there is none. */
export function noDestinationText(tab: MoveTab, fromId: string | null, book: Book): string {
  const from = currencyOf(fromId, book)?.code;
  if (tab === "TRANSFER") {
    return from === undefined ? "No tiene dos cuentas en la misma moneda para transferir." : `No tiene otra cuenta en ${from} para recibir la transferencia.`;
  }
  if (from === undefined) return "No tiene un par de cuentas para convertir: necesita dos en monedas distintas.";
  return "No tiene cuentas en otra moneda para recibir la conversión.";
}

/** The currencies of a move from one to another; undefined while there is nothing to exchange. */
export function exchangeOf({ accountId, toAccountId }: QuickEntryValues, book: Book): Exchange | undefined {
  const from = currencyOf(accountId, book);
  const to = currencyOf(toAccountId, book);
  if (from === undefined || to === undefined || from.code === to.code) return undefined;
  return { from, to };
}

/** The rate the two figures of a conversion stand for, once both can be read. */
export function rateLine(values: QuickEntryValues, book: Book): string | undefined {
  const exchange = exchangeOf(values, book);
  if (exchange === undefined) return undefined;
  const given = parseAmountInput(values.amount, ANY_SCALE);
  const received = parseAmountInput(values.received, ANY_SCALE);
  if (!given.ok || !received.ok) return undefined;
  return conversionRateText({ currency: exchange.from.code, amount: given.value }, { currency: exchange.to.code, amount: received.value });
}

/** What stays of the draft on another tab: no destination, received amount or category, which belong to the one left. */
export function valuesForAnotherTab(values: QuickEntryValues): QuickEntryValues {
  return { ...values, toAccountId: null, received: "", categoryId: null };
}

export function categoriesFor(type: CategoryType, book: Book): CategoryListItem[] {
  return book.categories.filter((category) => category.type === type);
}

export function draftValues(draft: NonNullable<WalletMovement["draft"]>): QuickEntryValues {
  const shared = { ...EMPTY_VALUES, accountId: draft.accountId, categoryId: draft.categoryId, amount: toInputText(draft.amount), note: draft.note };
  if (draft.kind !== "MOVE") return shared;
  return { ...shared, toAccountId: draft.toAccountId, received: toInputText(draft.received) };
}

const ids = (items: readonly { id: string }[]) => items.map((item) => item.id);

/** `1.250,50` as the API takes it, without the zeros that say nothing: `1250.5`. */
const plain = (value: string) => (value === "" ? "" : d(value).toFixed());

/** Whether the category is the one thing that differs from a draft. Only what the draft's kind shows counts. */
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
  // A day that was put back counts as untouched.
  const read: QuickEntryValues = { ...values, date: onDay(edited.effectiveAt, date) === edited.effectiveAt ? null : values.date };
  return onlyCategoryChanged(read, edited.draft);
}

/** Turns the draft of a tab into the movement the API takes. */
export function commandSchema(tab: QuickEntryTab, book: Book) {
  return formSchema<QuickEntryValues, QuickEntryCommand>((values, check) => {
    const accountId = check.choice("accountId", values.accountId, ids(moneyAccounts(book)), "Elija una cuenta.");
    // Without an account the submit has already failed; this only lets the amount be checked too.
    const currency = currencyOf(values.accountId, book) ?? { code: book.currencies[0]!.code, scale: ANY_SCALE };
    const amount = plain(check.positiveAmount("amount", values.amount, currency));
    const note = values.note.trim();
    if (note.length > NOTE_MAX) check.fail("note", `Use como máximo ${NOTE_MAX} caracteres.`);
    const date = values.date === null ? undefined : check.localDate("date", values.date);
    const categoryId = check.choice("categoryId", values.categoryId, ids(categoriesFor(tab, book)), "Elija una categoría.");
    const shared = { accountId, categoryId, amount, note };
    const command = (movement: QuickEntryCommand["movement"]): QuickEntryCommand => ({ ...(date !== undefined && { date }), movement });

    if (isMoveTab(tab)) {
      const toAccountId = check.choice("toAccountId", values.toAccountId, ids(destinations(tab, values.accountId, book)), "Elija la cuenta de destino.");
      const received = tab === "CONVERSION" ? receivedOf(values, book, check) : undefined;
      return command({ ...shared, kind: "MOVE", toAccountId, ...(received !== undefined && { received }) });
    }
    return command({ ...shared, kind: tab });
  });
}

function receivedOf(values: QuickEntryValues, book: Book, check: Checker<QuickEntryValues>): string | undefined {
  const exchange = exchangeOf(values, book);
  if (exchange === undefined) return undefined;
  if (values.received.trim() === "") return check.fail("received", "Indique cuánto recibió.");
  return plain(check.positiveAmount("received", values.received, exchange.to));
}
