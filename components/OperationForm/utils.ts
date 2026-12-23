import { categoriesOf, holdingAccounts } from "@/lib/accounts/options";
import type { Account } from "@/lib/accounts/types";
import { formSchema, type Checker, type Scaled } from "@/lib/forms/checker";
import { nowIn } from "@/lib/format";
import { COST_OPTIONS, DIRECTION_OPTIONS, FEES_KEY } from "./consts";
import type { Book, OperationBody, OperationType, OperationValues } from "./types";

export function emptyValues(book: Pick<Book, "accounts" | "timezone">): OperationValues {
  return {
    at: nowIn(book.timezone),
    description: "",
    accountId: null,
    toAccountId: null,
    categoryId: null,
    amount: "",
    toAmount: "",
    executed: "",
    hasFee: false,
    feeAmount: "",
    feeCategoryId: book.accounts.find((a) => a.systemKey === FEES_KEY)?.id ?? null,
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
    TRANSFER: values.hasFee,
    CONVERSION: needsExecutedValue(values, book) && values.executed.trim() === "",
    OPENING_BALANCE: values.costKind === "ASSUMED_AT_MARKET",
    ADJUSTMENT: values.direction === "INCREASE",
  }[type];
  return isLookedUp ? currency.code : undefined;
}

const ids = (accounts: readonly Account[]) => accounts.map((a) => a.id);

/** Turns a form into the command the API takes for its type (spec section 8). */
export function commandSchema(type: OperationType, book: Book) {
  return formSchema<OperationValues, OperationBody>((values, check) => {
    const accountId = check.choice("accountId", values.accountId, ids(mainAccounts(type, book)), "Choose an account.");
    // Without an account the submit has already failed; this only lets the amount be checked too.
    const currency = currencyOf(values.accountId, book) ?? { code: "These", scale: 18 };
    const money = (field: "amount" | "feeAmount") => ({ currency: currency.code, amount: check.positiveAmount(field, values[field], currency) });
    const inFunctional = (field: "cost" | "executed") => ({ currency: book.functional.code, amount: check.positiveAmount(field, values[field], book.functional) });
    const category = (kind: "INCOME" | "EXPENSE") => check.choice("categoryId", values.categoryId, ids(categoriesOf(book.accounts, kind)), "Choose a category.");

    const common = {
      effectiveAt: check.instant("at", values.at, book.timezone, book.originalAt),
      description: check.text("description", values.description, "Describe the operation."),
      ...overrideOf(type, values, book, check),
    };
    const fee = () => values.hasFee && { fee: { amount: money("feeAmount"), expenseAccountId: check.choice("feeCategoryId", values.feeCategoryId, ids(categoriesOf(book.accounts, "EXPENSE")), "Choose a category.") } };

    switch (type) {
      case "INCOME":
        return { ...common, type, assetAccountId: accountId, incomeLines: [{ accountId: category("INCOME"), amount: money("amount") }] };
      case "EXPENSE":
        return { ...common, type, assetAccountId: accountId, lines: [{ accountId: category("EXPENSE"), amount: money("amount") }] };
      case "TRANSFER": {
        const toAccountId = check.choice("toAccountId", values.toAccountId, ids(destinations(type, values.accountId, book)), "Choose another account in the same currency.");
        return { ...common, type, fromAccountId: accountId, toAccountId, amount: money("amount"), ...fee() };
      }
      case "CONVERSION": {
        const toAccountId = check.choice("toAccountId", values.toAccountId, ids(destinations(type, values.accountId, book)), "Choose an account in another currency.");
        const received = currencyOf(values.toAccountId, book) ?? { code: "These", scale: 18 };
        const isStated = needsExecutedValue(values, book) && values.executed.trim() !== "";
        return {
          ...common,
          type,
          fromAccountId: accountId,
          toAccountId,
          from: money("amount"),
          to: { currency: received.code, amount: check.positiveAmount("toAmount", values.toAmount, received) },
          ...(isStated && { executedFunctional: inFunctional("executed") }),
          ...fee(),
        };
      }
      case "OPENING_BALANCE":
        return { ...common, type, accountId, amount: money("amount"), ...(isForeign(currencyOf(values.accountId, book), book) && { cost: openingCost(values, check, () => inFunctional("cost")) }) };
      case "ADJUSTMENT":
        return {
          ...common,
          type,
          accountId,
          direction: check.choice("direction", values.direction, DIRECTION_OPTIONS.map((o) => o.value), "Say which way the balance goes.") as "INCREASE" | "DECREASE",
          amount: money("amount"),
          reason: check.text("reason", values.reason, "Say why the balance is adjusted."),
        };
    }
  });
}

/** R21: a foreign balance without its cost would make up a gain the day it is spent. */
function openingCost(values: OperationValues, check: Checker<OperationValues>, explicit: () => { currency: string; amount: string }) {
  const kind = check.choice("costKind", values.costKind, COST_OPTIONS.map((o) => o.value), "Say how the cost is known.");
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
        reason: check.text("overrideReason", values.overrideReason, "Say why this rate applies."),
      },
    ],
  };
}
