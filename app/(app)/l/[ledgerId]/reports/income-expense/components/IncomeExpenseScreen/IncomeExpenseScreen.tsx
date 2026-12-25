"use client";

import { QueryState } from "@/components/QueryState";
import { ReportBasis } from "@/components/ReportBasis";
import { ReportPage } from "@/components/ReportPage";
import { useReportOptions } from "@/components/ReportToolbar";
import { Alert } from "@/components/ui/Alert";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { CurrencyReport } from "../CurrencyReport";

export function IncomeExpenseScreen() {
  const { ledgerId } = useCurrentLedger();
  const { dates, ...toolbar } = useReportOptions({ period: "range" });
  const { from = "", to = "", recorded } = toolbar.options;
  const report = trpc.report.incomeExpense.useQuery({ ledgerId, from, to, recordedUpTo: dates.recordedUpTo });
  return (
    <ReportPage title="Ingresos y gastos" description="Lo que ganó y gastó. Mover o convertir su propio dinero no es ninguna de las dos cosas." toolbar={toolbar}>
      <QueryState query={report} loadingLabel="Cargando el informe" errorTitle="No se pudo cargar el informe">
        {(data) => (
          <>
            {data.currencies.length === 0 ? (
              <Alert tone="info" title="No hubo ingresos ni gastos en este período" />
            ) : (
              data.currencies.map((block) => <CurrencyReport key={block.currency} {...block} />)
            )}
            <ReportBasis recorded={recorded}>Cada moneda por separado, sin convertir. La diferencia sin conciliar es lo que movieron los ajustes de saldo y no está en los totales.</ReportBasis>
          </>
        )}
      </QueryState>
    </ReportPage>
  );
}
