"use client";

import { QueryState } from "@/components/QueryState";
import { ReportBasis } from "@/components/ReportBasis";
import { ReportPage } from "@/components/ReportPage";
import { Alert } from "@/components/ui/Alert";
import { StatementTable } from "../StatementTable";
import { useStatementReport } from "./hooks";
import type { StatementReportProps } from "./types";

export function StatementReport({ accounts }: StatementReportProps) {
  const { toolbar, statement, accountName, functionalCurrency } = useStatementReport({ accounts });
  return (
    <ReportPage title="Statement" description="Every movement of one account and its balance after each. A reversed operation and its reversal are both here." toolbar={toolbar}>
      {accountName === undefined ? (
        <Alert tone="info" title="Choose an account to see its statement" />
      ) : (
        <QueryState query={statement} loadingLabel="Loading the report" errorTitle="The report could not be loaded">
          {(data) => (
            <>
              {data.lines.length === 0 && <p>There were no movements in this period.</p>}
              <StatementTable statement={data} accountName={accountName} />
              <ReportBasis recorded={toolbar.options.recorded}>
                {`In the order it was recorded. A plus is a debit: money into an account, or spent in a category. Book values are in ${functionalCurrency}, at the rate each operation was recorded with.`}
              </ReportBasis>
            </>
          )}
        </QueryState>
      )}
    </ReportPage>
  );
}
