"use client";

import { QueryState } from "@/components/QueryState";
import { ReportBasis } from "@/components/ReportBasis";
import { ReportPage } from "@/components/ReportPage";
import { useReportOptions } from "@/components/ReportToolbar";
import { formatInstant } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { NetWorthTable } from "../NetWorthTable";
import { EMPTY } from "./styles";

export function NetWorthScreen() {
  const { ledgerId } = useCurrentLedger();
  const { dates, ...toolbar } = useReportOptions({ period: "day" });
  const report = trpc.report.netWorth.useQuery({ ledgerId, ...dates });
  return (
    <ReportPage title="Patrimonio neto" description="Lo que usted tiene menos lo que debe, en cada moneda por separado." toolbar={toolbar}>
      <QueryState query={report} loadingLabel="Cargando el informe" errorTitle="No se pudo cargar el informe">
        {(data) => (
          <>
            {data.currencies.length === 0 && <p className={EMPTY}>Ninguna cuenta tenía saldo entonces.</p>}
            {data.currencies.map((block) => (
              <NetWorthTable key={block.currency} {...block} />
            ))}
            <ReportBasis recorded={toolbar.options.recorded}>{`Saldos al ${formatInstant(data.asOf)}.`}</ReportBasis>
          </>
        )}
      </QueryState>
    </ReportPage>
  );
}
