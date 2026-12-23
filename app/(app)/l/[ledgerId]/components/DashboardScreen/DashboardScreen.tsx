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
      <PageHeader title="Dashboard" description="What you have and what you owe, now." />
      <QueryState query={balances} loadingLabel="Loading balances" errorTitle="The balances could not be loaded">
        {({ lines }) =>
          lines.length === 0 ? (
            <FirstSteps />
          ) : (
            <>
              <QueryState query={netWorth} loadingLabel="Loading net worth" errorTitle="Net worth could not be loaded">
                {(report) => (
                  <>
                    <IncompleteBanner unvalued={report.unvalued} into={[report.displayCurrency]} />
                    <NetWorthCard report={report} />
                  </>
                )}
              </QueryState>
              <QueryState query={accounts} loadingLabel="Loading accounts" errorTitle="The accounts could not be loaded">
                {(list) => <BalancesTable lines={lines} accounts={list} />}
              </QueryState>
            </>
          )
        }
      </QueryState>
    </div>
  );
}
