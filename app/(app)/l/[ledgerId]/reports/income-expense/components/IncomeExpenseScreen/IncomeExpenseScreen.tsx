"use client";

import { IncompleteBanner } from "@/components/IncompleteBanner";
import { MonthTable } from "@/components/MonthTable";
import { QueryState } from "@/components/QueryState";
import { ReportBasis } from "@/components/ReportBasis";
import { ReportPage } from "@/components/ReportPage";
import { useReportOptions } from "@/components/ReportToolbar";
import { Alert } from "@/components/ui/Alert";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { CategoryTable } from "../CategoryTable";
import { MONTH_COLUMNS } from "./consts";
import { incompleteMonths, isEmpty } from "./utils";

export function IncomeExpenseScreen() {
  const { ledgerId, ledger } = useCurrentLedger();
  const { dates, ...toolbar } = useReportOptions({ period: "range", hasCurrency: true });
  const { from = "", to = "", currency, recorded } = toolbar.options;
  const report = trpc.report.incomeExpense.useQuery({ ledgerId, from, to, displayCurrency: currency, recordedUpTo: dates.recordedUpTo });
  return (
    <ReportPage title="Income and expense" description="What you earned and spent. Moving or converting your own money is neither." toolbar={toolbar}>
      <QueryState query={report} loadingLabel="Loading the report" errorTitle="The report could not be loaded">
        {(data) => (
          <>
            <IncompleteBanner unvalued={data.unvalued} into={[data.displayCurrency]} />
            {isEmpty(data) ? (
              <Alert tone="info" title="Nothing was earned or spent in this period" />
            ) : (
              <>
                <MonthTable
                  label="By month"
                  currency={data.displayCurrency}
                  columns={MONTH_COLUMNS}
                  months={data.months}
                  total={data.totals}
                  incompleteMonths={incompleteMonths(data, ledger.timezone)}
                />
                <CategoryTable report={data} />
              </>
            )}
            <ReportBasis rates={data.basis} recorded={recorded}>
              {`In ${data.displayCurrency}. Each operation is valued at the rate of its own date.`}
            </ReportBasis>
          </>
        )}
      </QueryState>
    </ReportPage>
  );
}
