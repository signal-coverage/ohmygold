"use client";

import { MonthTable } from "@/components/MonthTable";
import { QueryState } from "@/components/QueryState";
import { ReportBasis } from "@/components/ReportBasis";
import { ReportPage } from "@/components/ReportPage";
import { useReportOptions } from "@/components/ReportToolbar";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { COLUMNS } from "./consts";

export function CashFlowScreen() {
  const { ledgerId } = useCurrentLedger();
  const { dates, ...toolbar } = useReportOptions({ period: "range" });
  const { from = "", to = "", recorded } = toolbar.options;
  const report = trpc.report.cashFlow.useQuery({ ledgerId, from, to, recordedUpTo: dates.recordedUpTo });
  return (
    <ReportPage title="Cash flow" description="What came into your accounts and what left them, month by month." toolbar={toolbar}>
      <QueryState query={report} loadingLabel="Loading the report" errorTitle="The report could not be loaded">
        {(data) => (
          <>
            <MonthTable label="Cash flow by month" currency={data.currency} columns={COLUMNS} months={data.months} total={data.total} />
            <ReportBasis recorded={recorded}>
              {`In ${data.currency}, the currency of the books, at the rate each operation was recorded with. Transfers between your own accounts are not in it; what a conversion gained or lost is.`}
            </ReportBasis>
          </>
        )}
      </QueryState>
    </ReportPage>
  );
}
