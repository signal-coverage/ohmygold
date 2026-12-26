import { useReportOptions } from "@/components/ReportToolbar";
import { accountLabel, accountOptions } from "@/lib/accounts/options";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import type { StatementReportProps } from "./types";
import { withCurrency } from "./utils";

export function useStatementReport({ accounts }: StatementReportProps) {
  const { ledgerId } = useCurrentLedger();
  const held = withCurrency(accounts);
  // Closed accounts and those of the posting rules too: their history is as readable as any.
  const { dates, ...toolbar } = useReportOptions({ period: "openRange", accounts: accountOptions(held, accounts) });
  const { account: accountId = "", from, to } = toolbar.options;
  const statement = trpc.report.statement.useQuery({ ledgerId, accountId, from, to, recordedUpTo: dates.recordedUpTo }, { enabled: accountId !== "" });
  const account = held.find((a) => a.id === accountId);
  return { toolbar, statement, account: account && { name: accountLabel(account, accounts), currency: account.currency } };
}
