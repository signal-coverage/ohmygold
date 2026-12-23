"use client";

import { QueryState } from "@/components/QueryState";
import { ReportBasis } from "@/components/ReportBasis";
import { ReportPage } from "@/components/ReportPage";
import { Alert } from "@/components/ui/Alert";
import { StatementTable } from "../StatementTable";
import { DESCRIPTION, TITLE } from "./consts";
import { useStatementReport } from "./hooks";
import type { StatementReportProps } from "./types";

export function StatementReport({ accounts }: StatementReportProps) {
  const { toolbar, statement, accountName, functionalCurrency } = useStatementReport({ accounts });
  return (
    <ReportPage title={TITLE} description={DESCRIPTION} toolbar={toolbar}>
      {accountName === undefined ? (
        <Alert tone="info" title="Elija una cuenta para ver su extracto" />
      ) : (
        <QueryState query={statement} loadingLabel="Cargando el informe" errorTitle="No se pudo cargar el informe">
          {(data) => (
            <>
              {data.lines.length === 0 && <p>No hubo movimientos en este período.</p>}
              <StatementTable statement={data} accountName={accountName} />
              <ReportBasis recorded={toolbar.options.recorded}>
                {`En el orden en que se registró. Un signo más es un débito: dinero que entra en una cuenta o que se gasta en una categoría. Los valores contables están en ${functionalCurrency}, al tipo de cambio con el que se registró cada operación.`}
              </ReportBasis>
            </>
          )}
        </QueryState>
      )}
    </ReportPage>
  );
}
