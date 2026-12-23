import { useReportOptions } from "@/components/ReportToolbar";
import { accountLabel, accountOptions } from "@/lib/accounts/options";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import type { StatementReportProps } from "./types";

export function useStatementReport({ accounts }: StatementReportProps) {
  const { ledgerId, ledger } = useCurrentLedger();
  // Closed accounts and those of the posting rules too: their history is as readable as any.
  const { dates, ...toolbar } = useReportOptions({ period: "openRange", accounts: accountOptions(accounts, accounts) });
  const { account: accountId = "", from, to } = toolbar.options;
  const statement = trpc.report.statement.useQuery({ ledgerId, accountId, from, to, recordedUpTo: dates.recordedUpTo }, { enabled: accountId !== "" });
  const account = accounts.find((a) => a.id === accountId);
  return { toolbar, statement, accountName: account && accountLabel(account, accounts), functionalCurrency: ledger.functionalCurrency };
}
