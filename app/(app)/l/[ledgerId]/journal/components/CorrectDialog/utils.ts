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
 * own, where saving would move the amount unseen. The reason of an adjustment is not in the journal, so it stays empty
 * and the form asks for it.
 */
export function originalValues(item: JournalItem, accounts: readonly Account[]): OriginalOperation | undefined {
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

  const common: Partial<OperationValues> = {
    at: toLocalDateTime(item.effectiveAt),
    description: item.description,
    categoryId: item.category?.id ?? null,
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
      if (to === undefined || from === undefined) return undefined;
      return { type: "CONVERSION", values: { ...common, accountId: from.accountId, toAccountId: to.accountId, amount: typed(from.amount), toAmount: typed(to.amount) } };
    }
    case "OPENING_BALANCE":
      return { type: "OPENING_BALANCE", values: { ...common, accountId: first.accountId, amount: typed(first.amount) } };
    case "ADJUSTMENT":
      return { type: "ADJUSTMENT", values: { ...common, accountId: first.accountId, amount: typed(first.amount), direction: isCredit(first) ? "DECREASE" : "INCREASE" } };
    default:
      return undefined;
  }
}
