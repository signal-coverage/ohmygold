import type { OperationValues } from "@/components/OperationForm";
import { isBookkeeping } from "@/lib/accounts/options";
import type { Account } from "@/lib/accounts/types";
import { toInputText, toLocalDateTime } from "@/lib/format";
import { SYSTEM_KEYS } from "@/server/application/system-keys";
import type { JournalItem } from "../JournalScreen/types";
import type { OriginalOperation } from "./types";

type Posting = JournalItem["postings"][number];

const isCredit = (posting: Posting) => posting.amount.startsWith("-");
/** A recorded figure as its field takes it: unsigned, as amounts are entered. It works on the text: an amount never becomes a number. */
const typed = (amount: string) => toInputText(amount.replace("-", ""));

/**
 * The form values of a recorded operation, read back from its movements: the API does not serve the stored command.
 * Undefined when the form cannot hold them: several income or expense lines, or one on an account other than the books'
 * own, where saving would move the amount unseen. The reasons of an adjustment and of a rate given for the operation are
 * not in the journal, so they stay empty and the form asks for them.
 */
export function originalValues(item: JournalItem, accounts: readonly Account[], { functional }: { functional: string }): OriginalOperation | undefined {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const kindOf = (p: Posting) => byId.get(p.accountId)?.kind;
  const isOwn = (p: Posting) => {
    const account = byId.get(p.accountId);
    return account !== undefined && !isBookkeeping(account);
  };
  const own = item.postings.filter(isOwn);
  const held = own.filter((p) => kindOf(p) === "ASSET" || kindOf(p) === "LIABILITY");
  const income = own.filter((p) => kindOf(p) === "INCOME");
  const expenses = own.filter((p) => kindOf(p) === "EXPENSE");

  const isOnBooks = (p: Posting, key: string) => byId.get(p.accountId)?.systemKey === key;

  const overridden = item.postings.find((p) => p.rateOrigin === "USER_OVERRIDE");
  const common: Partial<OperationValues> = {
    at: toLocalDateTime(item.effectiveAt),
    description: item.description,
    categoryId: item.category?.id ?? null,
    ...(overridden && { overrideBase: overridden.currency, overrideRate: typed(overridden.rate) }),
  };
  const [first] = held;
  if (first === undefined) return undefined;

  switch (item.type) {
    case "INCOME":
      if (income.length !== 1 || expenses.length > 0 || !isOnBooks(income[0]!, SYSTEM_KEYS.income)) return undefined;
      return { type: "INCOME", values: { ...common, accountId: first.accountId, amount: typed(income[0]!.amount) } };
    case "EXPENSE":
      if (expenses.length !== 1 || !isOnBooks(expenses[0]!, SYSTEM_KEYS.expenses)) return undefined;
      return { type: "EXPENSE", values: { ...common, accountId: first.accountId, amount: typed(expenses[0]!.amount) } };
    case "TRANSFER": {
      const to = held.find((p) => !isCredit(p));
      const from = held.find(isCredit);
      if (to === undefined || from === undefined) return undefined;
      return { type: "TRANSFER", values: { ...common, accountId: from.accountId, toAccountId: to.accountId, amount: typed(to.amount) } };
    }
    case "CONVERSION": {
      const to = held.find((p) => !isCredit(p));
      const from = held.find(isCredit);
      // The clearing account holds the converted amount at its executed value; the account it left holds it at carrying cost.
      const cleared = item.postings.find((p) => !isOwn(p) && kindOf(p) === "ASSET" && !isCredit(p));
      if (to === undefined || from === undefined || cleared === undefined) return undefined;
      const isBetweenForeign = from.currency !== functional && to.currency !== functional;
      return {
        type: "CONVERSION",
        values: { ...common, accountId: from.accountId, toAccountId: to.accountId, amount: typed(cleared.amount), toAmount: typed(to.amount) },
        // The journal marks a stated value and one from the rate table alike, and the latter must not be sent for other amounts.
        ...(isBetweenForeign && { bookedValue: cleared.functionalAmount }),
      };
    }
    case "OPENING_BALANCE": {
      const cost = first.rateSource === "EXPLICIT_COST" ? { costKind: "EXPLICIT", cost: typed(first.functionalAmount) } : { costKind: "ASSUMED_AT_MARKET" };
      return { type: "OPENING_BALANCE", values: { ...common, accountId: first.accountId, amount: typed(first.amount), ...(first.currency !== functional && cost) } };
    }
    case "ADJUSTMENT":
      return { type: "ADJUSTMENT", values: { ...common, accountId: first.accountId, amount: typed(first.amount), direction: isCredit(first) ? "DECREASE" : "INCREASE" } };
    default:
      return undefined;
  }
}
