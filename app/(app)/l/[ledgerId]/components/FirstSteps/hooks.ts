import { holdingAccounts } from "@/lib/accounts/options";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ledgerPath } from "@/lib/ledger/routes";
import { trpc } from "@/lib/trpc/client";
import type { Step } from "./types";

export function useFirstSteps(): { steps: Step[]; canWrite: boolean } {
  const { ledgerId, ledger, canWrite } = useCurrentLedger();
  // While they load, or if they fail, nothing is marked as done and every link still works.
  const accounts = trpc.account.list.useQuery({ ledgerId }, { enabled: canWrite });
  const rates = trpc.rate.list.useQuery({ ledgerId }, { enabled: canWrite });
  return {
    canWrite,
    steps: [
      {
        label: "Create your accounts",
        hint: "Where your money is: a bank account, cash, a wallet.",
        href: ledgerPath(ledgerId, "/accounts"),
        isDone: holdingAccounts(accounts.data ?? [], ["ASSET", "LIABILITY"]).length > 0,
      },
      {
        label: "Add an exchange rate",
        hint: `Only needed if you hold a currency other than ${ledger.functionalCurrency}.`,
        href: ledgerPath(ledgerId, "/rates"),
        isDone: (rates.data ?? []).length > 0,
      },
      {
        label: "Record an opening balance",
        hint: 'What each account holds today. Choose the type "Opening balance".',
        href: ledgerPath(ledgerId, "/operations/new"),
        isDone: false,
      },
    ],
  };
}
