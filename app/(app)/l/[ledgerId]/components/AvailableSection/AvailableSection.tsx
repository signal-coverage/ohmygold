"use client";

import { QueryState } from "@/components/QueryState";
import { useMoneyText, useWalletOverview } from "@/lib/wallet/hooks";
import { HomeSection } from "../HomeSection";
import { AccountCard } from "./components/AccountCard";
import { CARDS, FIGURE, FIGURES } from "./styles";

/** What there is to spend, a figure per currency, and each account that makes it up. */
export function AvailableSection() {
  const overview = useWalletOverview();
  const money = useMoneyText();
  return (
    <HomeSection title="Disponible">
      <QueryState query={overview} loadingLabel="Cargando lo disponible" errorTitle="No se pudo cargar lo disponible">
        {({ available, accounts }) => (
          <>
            <div className={FIGURES}>
              {available.map(({ currency, amount }) => (
                <p key={currency} className={FIGURE}>
                  {money(amount, currency)}
                </p>
              ))}
            </div>
            <ul className={CARDS}>
              {accounts.map((account) => (
                <AccountCard key={account.accountId} account={account} />
              ))}
            </ul>
          </>
        )}
      </QueryState>
    </HomeSection>
  );
}
