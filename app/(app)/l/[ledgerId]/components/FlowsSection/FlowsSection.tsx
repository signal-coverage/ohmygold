"use client";

import { QueryState } from "@/components/QueryState";
import { useWalletOverview } from "@/lib/wallet/hooks";
import { HomeSection } from "../HomeSection";
import { FlowTile } from "./components/FlowTile";
import { PAIR } from "./styles";

/** What was spent and earned this month, each currency on its own. */
export function FlowsSection() {
  const overview = useWalletOverview();
  return (
    <HomeSection title="Este mes">
      <QueryState query={overview} loadingLabel="Cargando el resumen del mes" errorTitle="No se pudo cargar el resumen del mes">
        {({ flows }) =>
          flows.map(({ currency, spent, earned, trend }) => (
            <div key={currency} className={PAIR}>
              <FlowTile label="Gastos" currency={currency} amount={spent} trend={trend.map((month) => month.spent)} />
              <FlowTile label="Ingresos" currency={currency} amount={earned} trend={trend.map((month) => month.earned)} isIncome />
            </div>
          ))
        }
      </QueryState>
    </HomeSection>
  );
}
