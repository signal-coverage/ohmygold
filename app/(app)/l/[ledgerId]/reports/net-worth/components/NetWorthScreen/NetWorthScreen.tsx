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
import { valuationText } from "@/lib/format/valuation";

export function NetWorthScreen() {
  const { ledgerId } = useCurrentLedger();
  const { dates, ...toolbar } = useReportOptions({ period: "day", hasCurrency: true });
  const report = trpc.report.netWorth.useQuery({ ledgerId, displayCurrency: toolbar.options.currency, ...dates });
  return (
    <ReportPage title="Patrimonio neto" description="Lo que usted tiene menos lo que debe, cada saldo a su valor de ese día." toolbar={toolbar}>
      <QueryState query={report} loadingLabel="Cargando el informe" errorTitle="No se pudo cargar el informe">
        {(data) => (
          <>
            <IncompleteBanner unvalued={data.unvalued} into={[data.displayCurrency]} />
            <NetWorthTable report={data} />
            <ReportBasis rates={data.basis} recorded={toolbar.options.recorded}>
              {`Valuado al ${valuationText(data.basis.valuation)} del ${formatInstant(data.asOf)}.`}
            </ReportBasis>
          </>
        )}
      </QueryState>
    </ReportPage>
  );
}
