"use client";

import { QueryState } from "@/components/QueryState";
import { ReportBasis } from "@/components/ReportBasis";
import { ReportPage } from "@/components/ReportPage";
import { useReportOptions } from "@/components/ReportToolbar";
import { Alert } from "@/components/ui/Alert";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { CurrencyCashFlow } from "../CurrencyCashFlow";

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
            {data.currencies.length === 0 ? (
              <Alert tone="info" title="No hubo saldo ni movimientos en este período" />
            ) : (
              data.currencies.map((block) => <CurrencyCashFlow key={block.currency} {...block} />)
            )}
            <ReportBasis recorded={recorded}>Cada moneda por separado, sin convertir. Entradas es lo que llegó a sus cuentas, ya descontadas las retenciones.</ReportBasis>
          </>
        )}
      </QueryState>
    </ReportPage>
  );
}
