"use client";

import { IncompleteBanner } from "@/components/IncompleteBanner";
import { QueryState } from "@/components/QueryState";
import { ReportBasis } from "@/components/ReportBasis";
import { ReportPage } from "@/components/ReportPage";
import { useReportOptions } from "@/components/ReportToolbar";
import { formatInstant } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { NetWorthTable } from "../NetWorthTable";

export function NetWorthScreen() {
  const { ledgerId, ledger } = useCurrentLedger();
  const { dates, ...toolbar } = useReportOptions({ period: "day", hasCurrency: true });
  const report = trpc.report.netWorth.useQuery({ ledgerId, displayCurrency: toolbar.options.currency, ...dates });
  return (
    <ReportPage title="Net worth" description="What you have minus what you owe, each balance at its value on the day." toolbar={toolbar}>
      <QueryState query={report} loadingLabel="Loading the report" errorTitle="The report could not be loaded">
        {(data) => (
          <>
            <IncompleteBanner unvalued={data.unvalued} into={[data.displayCurrency]} />
            <NetWorthTable report={data} />
            <ReportBasis rates={data.basis} recorded={toolbar.options.recorded}>
              {`Valued at the ${data.basis.valuation} of ${formatInstant(data.asOf, ledger.timezone)}.`}
            </ReportBasis>
          </>
        )}
      </QueryState>
    </ReportPage>
  );
}
