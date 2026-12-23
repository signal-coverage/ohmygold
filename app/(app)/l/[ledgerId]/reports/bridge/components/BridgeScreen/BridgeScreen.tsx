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
    <ReportPage title="Variación del patrimonio" description="Por qué cambió su patrimonio neto entre dos fechas." toolbar={toolbar}>
      <QueryState query={report} loadingLabel="Cargando el informe" errorTitle="No se pudo cargar el informe">
        {(data) => (
          <>
            <BridgeReport bridge={data} />
            {/* The report does not carry its policy; the server takes it from these settings of the ledger. */}
            <ReportBasis rates={{ rateSource: ledger.defaultRateSource, maxAgeMs: ledger.rateMaxAgeDays * DAY_MS }} recorded={recorded}>
              {`En ${data.currency}. El patrimonio neto se valúa al tipo de cambio de cierre de cada fecha; los ingresos y gastos, al de su propia fecha.`}
            </ReportBasis>
          </>
        )}
      </QueryState>
    </ReportPage>
  );
}
