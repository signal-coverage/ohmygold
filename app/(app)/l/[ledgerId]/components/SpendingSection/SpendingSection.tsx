"use client";

import { QueryState } from "@/components/QueryState";
import { useWalletOverview } from "@/lib/wallet/hooks";
import { HomeSection } from "../HomeSection";
import { CurrencySpending } from "./components/CurrencySpending";
import { EMPTY } from "./styles";

/** This month's spending by category, each currency on its own. */
export function SpendingSection() {
  const overview = useWalletOverview();
  return (
    <HomeSection title="Gasto por categoría">
      <QueryState query={overview} loadingLabel="Cargando el gasto por categoría" errorTitle="No se pudo cargar el gasto por categoría">
        {({ spending }) => {
          const spent = spending.filter(({ categories }) => categories.length > 0);
          if (spent.length === 0) return <p className={EMPTY}>Todavía no hay gastos este mes.</p>;
          return spent.map((ofCurrency) => <CurrencySpending key={ofCurrency.currency} spending={ofCurrency} />);
        }}
      </QueryState>
    </HomeSection>
  );
}
