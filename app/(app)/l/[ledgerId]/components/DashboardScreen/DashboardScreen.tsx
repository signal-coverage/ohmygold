"use client";

import { IncompleteBanner } from "@/components/IncompleteBanner";
import { PageHeader } from "@/components/PageHeader";
import { QueryState } from "@/components/QueryState";
import { BalancesTable } from "../BalancesTable";
import { FirstSteps } from "../FirstSteps";
import { NetWorthCard } from "../NetWorthCard";
import { useDashboard } from "./hooks";
import { SCREEN } from "./styles";

export function DashboardScreen() {
  const { balances, netWorth, accounts } = useDashboard();
  return (
    <div className={SCREEN}>
      <PageHeader title="Panel" description="Lo que usted tiene y lo que debe, ahora." />
      <QueryState query={balances} loadingLabel="Cargando saldos" errorTitle="No se pudieron cargar los saldos">
        {({ lines }) =>
          lines.length === 0 ? (
            <FirstSteps />
          ) : (
            <>
              <QueryState query={netWorth} loadingLabel="Cargando el patrimonio neto" errorTitle="No se pudo cargar el patrimonio neto">
                {(report) => (
                  <>
                    <IncompleteBanner unvalued={report.unvalued} into={[report.displayCurrency]} />
                    <NetWorthCard report={report} />
                  </>
                )}
              </QueryState>
              <QueryState query={accounts} loadingLabel="Cargando cuentas" errorTitle="No se pudieron cargar las cuentas">
                {(list) => <BalancesTable lines={lines} accounts={list} />}
              </QueryState>
            </>
          )
        }
      </QueryState>
    </div>
  );
}
