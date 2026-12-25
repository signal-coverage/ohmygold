import { holdingAccounts } from "@/lib/accounts/options";
import type { Account } from "@/lib/accounts/types";
import { formSchema, type Checker, type Scaled } from "@/lib/forms/checker";
import { figureOf, nowLocal } from "@/lib/format";
import { isCategoryType } from "@/server/application/categories/consts";
import type { CategoryListItem } from "@/server/application/use-cases/list-categories";
import { BOOKS_ACCOUNT_KEYS, COST_OPTIONS, DIRECTION_OPTIONS, NOTE_MAX, NO_BOOKS_ACCOUNT } from "./consts";
import type { Book, OperationBody, OperationDraft, OperationSubmission, OperationType, OperationValues } from "./types";

export function emptyValues(): OperationValues {
  return {
    at: nowLocal(),
    description: "",
    accountId: null,
    toAccountId: null,
    categoryId: null,
    amount: "",
    toAmount: "",
    executed: "",
    costKind: null,
    cost: "",
    direction: null,
    reason: "",
    overrideBase: null,
    overrideRate: "",
    overrideReason: "",
  };
}

/** The accounts an operation may be about. Only an opening balance can be about a debt. */
export function mainAccounts(type: OperationType, book: Book): Account[] {
  return holdingAccounts(book.accounts, type === "OPENING_BALANCE" ? ["ASSET", "LIABILITY"] : ["ASSET"]);
}

/** Where a transfer or conversion can go: the same currency for the one, another for the other. */
export function destinations(type: "TRANSFER" | "CONVERSION", fromId: string | null, book: Book): Account[] {
  const from = book.accounts.find((a) => a.id === fromId);
  return mainAccounts(type, book).filter((a) => a.id !== fromId && (from === undefined || (a.currency === from.currency) === (type === "TRANSFER")));
}

/** The categories of that type of operation; none for the types that take none. */
export function categoriesFor(type: OperationType, book: Book): CategoryListItem[] {
  return book.categories.filter((category) => category.type === type);
}

/** The system account that type posts its line to. Books made before categories lack it. */
function booksAccount(type: OperationType, book: Book): string | undefined {
  return book.accounts.find((a) => a.isSystem && a.systemKey === BOOKS_ACCOUNT_KEYS[type])?.id;
}

/** Why these books cannot record that type of operation at all. */
export function unsupportedReason(type: OperationType, book: Book): string | undefined {
  return BOOKS_ACCOUNT_KEYS[type] !== undefined && booksAccount(type, book) === undefined ? NO_BOOKS_ACCOUNT : undefined;
}

export function currencyOf(accountId: string | null, book: Book): Scaled | undefined {
  const code = book.accounts.find((a) => a.id === accountId)?.currency;
  return book.currencies.find((c) => c.code === code);
}

export function isForeign(currency: Scaled | undefined, book: Book): boolean {
  return currency !== undefined && currency.code !== book.functional.code;
}

/** Whether a conversion moves no money in the ledger's own currency, so its worth there has to come from elsewhere. */
export function needsExecutedValue(values: OperationValues, book: Book): boolean {
  return isForeign(currencyOf(values.accountId, book), book) && isForeign(currencyOf(values.toAccountId, book), book);
}

/** The foreign currency whose exchange rate the server will look up for this operation, if any (the posting rules, seen from here). */
export function rateNeeded(type: OperationType, values: OperationValues, book: Book): string | undefined {
  const currency = currencyOf(values.accountId, book);
  if (currency === undefined || !isForeign(currency, book)) return undefined;
  const isLookedUp = {
    INCOME: true,
    EXPENSE: true,
    TRANSFER: false,
    CONVERSION: needsExecutedValue(values, book) && values.executed.trim() === "",
    OPENING_BALANCE: values.costKind === "ASSUMED_AT_MARKET",
    ADJUSTMENT: values.direction === "INCREASE",
  }[type];
  return isLookedUp ? currency.code : undefined;
}

const ids = (items: readonly { id: string }[]) => items.map((item) => item.id);

/** What a record says of an operation but its category, so that two ways of writing one figure read alike. The reasons are in no record. */
function recorded({ at, description, accountId, toAccountId, amount, toAmount, executed, costKind, cost, direction, overrideBase, overrideRate }: OperationValues) {
  const figures = [amount, toAmount, executed, cost, overrideRate].map(figureOf);
  return JSON.stringify([at.date, at.time, description.trim(), accountId, toAccountId, costKind, direction, overrideBase, ...figures]);
}

/** Whether another category is all that the values change of the operation they started from. */
export function onlyCategoryChanged(values: OperationValues, original: Partial<OperationValues>): boolean {
  const saved = { ...emptyValues(), ...original };
  return values.categoryId !== saved.categoryId && recorded(values) === recorded(saved);
}

/** Where a category titles the movement, its note may say nothing. */
function noteOf(values: OperationValues, check: Checker<OperationValues>): string {
  const note = values.description.trim();
  return note.length > NOTE_MAX ? check.fail("description", `Use como máximo ${NOTE_MAX} caracteres.`) : note;
}

function categoryChoice(type: OperationType, values: OperationValues, book: Book, check: Checker<OperationValues>): string {
  return check.choice("categoryId", values.categoryId, ids(categoriesFor(type, book)), "Elija una categoría.");
}

/** Turns a form into the command the API takes for its type (spec section 8), and the category that goes beside it. */
export function commandSchema(type: OperationType, book: Book) {
  return formSchema<OperationValues, OperationDraft>((values, check) => draftOf(type, values, book, check));
}

/** As `commandSchema`, but when another category is all that differs from `relabelFrom`, only that is read. */
export function submissionSchema(type: OperationType, book: Book, relabelFrom?: Partial<OperationValues>) {
  return formSchema<OperationValues, OperationSubmission>((values, check) =>
    relabelFrom !== undefined && onlyCategoryChanged(values, relabelFrom) ? { relabelTo: categoryChoice(type, values, book, check) } : draftOf(type, values, book, check),
  );
}

function draftOf(type: OperationType, values: OperationValues, book: Book, check: Checker<OperationValues>): OperationDraft {
  const accountId = check.choice("accountId", values.accountId, ids(mainAccounts(type, book)), "Elija una cuenta.");
  // Without an account the submit has already failed; this only lets the amount be checked too.
  const currency = currencyOf(values.accountId, book) ?? { code: "esta moneda", scale: 18 };
  const money = () => ({ currency: currency.code, amount: check.positiveAmount("amount", values.amount, currency) });
  const inFunctional = (field: "cost" | "executed") => ({ currency: book.functional.code, amount: check.positiveAmount(field, values[field], book.functional) });
  const categoryId = isCategoryType(type) ? categoryChoice(type, values, book, check) : undefined;
  const line = () => ({ accountId: booksAccount(type, book) ?? check.fail("accountId", NO_BOOKS_ACCOUNT), amount: money() });

  const common = {
    effectiveAt: check.instant("at", values.at, book.originalAt),
    description: isCategoryType(type) ? noteOf(values, check) : check.text("description", values.description, "Describa la operación."),
    ...overrideOf(type, values, book, check),
  };

  const command = (): OperationBody => {
    switch (type) {
      case "INCOME":
        return { ...common, type, assetAccountId: accountId, incomeLines: [line()] };
      case "EXPENSE":
        return { ...common, type, assetAccountId: accountId, lines: [line()] };
      case "TRANSFER": {
        const toAccountId = check.choice("toAccountId", values.toAccountId, ids(destinations(type, values.accountId, book)), "Elija otra cuenta en la misma moneda.");
        return { ...common, type, fromAccountId: accountId, toAccountId, amount: money() };
      }
      case "CONVERSION": {
        const toAccountId = check.choice("toAccountId", values.toAccountId, ids(destinations(type, values.accountId, book)), "Elija una cuenta en otra moneda.");
        const received = currencyOf(values.toAccountId, book) ?? { code: "esta moneda", scale: 18 };
        const isStated = needsExecutedValue(values, book) && values.executed.trim() !== "";
        return {
          ...common,
          type,
          fromAccountId: accountId,
          toAccountId,
          from: money(),
          to: { currency: received.code, amount: check.positiveAmount("toAmount", values.toAmount, received) },
          ...(isStated && { executedFunctional: inFunctional("executed") }),
        };
      }
      case "OPENING_BALANCE":
        return { ...common, type, accountId, amount: money(), ...(isForeign(currencyOf(values.accountId, book), book) && { cost: openingCost(values, check, () => inFunctional("cost")) }) };
      case "ADJUSTMENT":
        return {
          ...common,
          type,
          accountId,
          direction: check.choice("direction", values.direction, DIRECTION_OPTIONS.map((o) => o.value), "Indique si el saldo sube o baja.") as "INCREASE" | "DECREASE",
          amount: money(),
          reason: check.text("reason", values.reason, "Indique por qué se ajusta el saldo."),
        };
    }
  };
  return { command: command(), ...(categoryId !== undefined && { categoryId }) };
}

/** R21: a foreign balance without its cost would make up a gain the day it is spent. */
function openingCost(values: OperationValues, check: Checker<OperationValues>, explicit: () => { currency: string; amount: string }) {
  const kind = check.choice("costKind", values.costKind, COST_OPTIONS.map((o) => o.value), "Indique cómo se conoce el costo.");
  return kind === "EXPLICIT" ? { kind: "EXPLICIT" as const, functional: explicit() } : { kind: "ASSUMED_AT_MARKET" as const };
}

/** The rate given for this operation only. One typed for another currency is not sent: the account was changed since. */
function overrideOf(type: OperationType, values: OperationValues, book: Book, check: Checker<OperationValues>) {
  if (values.overrideBase === null || values.overrideBase !== rateNeeded(type, values, book)) return {};
  return {
    rateOverrides: [
      {
        base: values.overrideBase,
        quote: book.functional.code,
        rate: check.rate("overrideRate", values.overrideRate),
        reason: check.text("overrideReason", values.overrideReason, "Indique por qué corresponde este tipo de cambio."),
      },
    ],
  };
}
