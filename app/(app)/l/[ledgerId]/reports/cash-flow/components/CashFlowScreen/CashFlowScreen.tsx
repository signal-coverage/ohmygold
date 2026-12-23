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
    <ReportPage title="Flujo de fondos" description="Lo que entró en sus cuentas y lo que salió, mes a mes." toolbar={toolbar}>
      <QueryState query={report} loadingLabel="Cargando el informe" errorTitle="No se pudo cargar el informe">
        {(data) => (
          <>
            <MonthTable label="Flujo de fondos por mes" currency={data.currency} columns={COLUMNS} months={data.months} total={data.total} />
            <ReportBasis recorded={recorded}>
              {`En ${data.currency}, la moneda de la contabilidad, al tipo de cambio con el que se registró cada operación. No incluye las transferencias entre sus propias cuentas; sí lo que ganó o perdió una conversión.`}
            </ReportBasis>
          </>
        )}
      </QueryState>
    </ReportPage>
  );
}
