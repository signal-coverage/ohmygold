"use client";

import { QueryState } from "@/components/QueryState";
import { ReportBasis } from "@/components/ReportBasis";
import { ReportPage } from "@/components/ReportPage";
import { useReportOptions } from "@/components/ReportToolbar";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { BridgeReport } from "../BridgeReport";
import { DAY_MS } from "./consts";

export function BridgeScreen() {
  const { ledgerId, ledger } = useCurrentLedger();
  const { dates, ...toolbar } = useReportOptions({ period: "range", hasCurrency: true });
  const { from = "", to = "", currency, recorded } = toolbar.options;
  const report = trpc.report.bridge.useQuery({ ledgerId, from, to, displayCurrency: currency, recordedUpTo: dates.recordedUpTo });
  return (
    <ReportPage title="Net worth bridge" description="Why your net worth changed between two dates." toolbar={toolbar}>
      <QueryState query={report} loadingLabel="Loading the report" errorTitle="The report could not be loaded">
        {(data) => (
          <>
            <BridgeReport bridge={data} />
            {/* The report does not carry its policy; the server takes it from these settings of the ledger. */}
            <ReportBasis rates={{ rateSource: ledger.defaultRateSource, maxAgeMs: ledger.rateMaxAgeDays * DAY_MS }} recorded={recorded}>
              {`In ${data.currency}. Net worth is valued at the closing rate of each date, income and expense at the rate of their own.`}
            </ReportBasis>
          </>
        )}
      </QueryState>
    </ReportPage>
  );
}
