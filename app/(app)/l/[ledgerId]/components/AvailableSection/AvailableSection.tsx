"use client";

import { useState } from "react";
import { QueryState } from "@/components/QueryState";
import { useMoneyText, useWalletOverview } from "@/lib/wallet/hooks";
import type { WalletAccount } from "@/lib/wallet/types";
import { HomeSection } from "../HomeSection";
import { OpeningBalanceDialog } from "../OpeningBalanceDialog";
import { AccountCard } from "./components/AccountCard";
import { CARDS, FIGURE, FIGURES } from "./styles";

/** What there is to spend, a figure per currency, and each account that makes it up. */
export function AvailableSection() {
  const overview = useWalletOverview();
  const money = useMoneyText();
  // Held here and not by the card, which stops offering it once a save with a lost reply shows up.
  const [opening, setOpening] = useState<WalletAccount>();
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
                <AccountCard key={account.accountId} account={account} onOpeningBalance={setOpening} />
              ))}
            </ul>
          </>
        )}
      </QueryState>
      <OpeningBalanceDialog account={opening} onClose={() => setOpening(undefined)} />
    </HomeSection>
  );
}
