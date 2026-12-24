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
import { incompleteMonths, isEmpty, rowNames } from "./utils";

export function IncomeExpenseScreen() {
  const { ledgerId } = useCurrentLedger();
  const { dates, ...toolbar } = useReportOptions({ period: "range", hasCurrency: true });
  const { from = "", to = "", currency, recorded } = toolbar.options;
  const report = trpc.report.incomeExpense.useQuery({ ledgerId, from, to, displayCurrency: currency, recordedUpTo: dates.recordedUpTo });
  return (
    <ReportPage title="Ingresos y gastos" description="Lo que ganó y gastó. Mover o convertir su propio dinero no es ninguna de las dos cosas." toolbar={toolbar}>
      <QueryState query={report} loadingLabel="Cargando el informe" errorTitle="No se pudo cargar el informe">
        {(data) => (
          <>
            <IncompleteBanner unvalued={data.unvalued} into={[data.displayCurrency]} names={rowNames(data)} />
            {isEmpty(data) ? (
              <Alert tone="info" title="No hubo ingresos ni gastos en este período" />
            ) : (
              <>
                <MonthTable
                  label="Por mes"
                  currency={data.displayCurrency}
                  columns={MONTH_COLUMNS}
                  months={data.months}
                  total={data.totals}
                  incompleteMonths={incompleteMonths(data)}
                />
                <CategoryTable report={data} />
              </>
            )}
            <ReportBasis rates={data.basis} recorded={recorded}>
              {`En ${data.displayCurrency}. Cada operación se valúa al tipo de cambio de su propia fecha.`}
            </ReportBasis>
          </>
        )}
      </QueryState>
    </ReportPage>
  );
}
