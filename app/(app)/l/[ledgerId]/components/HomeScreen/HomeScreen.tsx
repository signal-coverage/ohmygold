"use client";

import { PageHeader } from "@/components/PageHeader";
import { useWalletOverview } from "@/lib/wallet/hooks";
import { AvailableSection } from "../AvailableSection";
import { FirstSteps } from "../FirstSteps";
import { FlowsSection } from "../FlowsSection";
import { MovementsSection } from "../MovementsSection";
import { QuickEntry, QuickEntryProvider } from "../QuickEntry";
import { SpendingSection } from "../SpendingSection";
import { BOARD, COLUMN, SCREEN } from "./styles";

export function HomeScreen() {
  const overview = useWalletOverview();
  // Without an account that holds money there is nothing to show yet. Until that is known, each section says it loads.
  const hasNoMoneyAccounts = overview.data?.accounts.length === 0;
  return (
    <div className={SCREEN}>
      <PageHeader title="Inicio" />
      {hasNoMoneyAccounts ? (
        <FirstSteps />
      ) : (
        <QuickEntryProvider>
          <div className={BOARD}>
            <div className={COLUMN}>
              <AvailableSection />
              <SpendingSection />
              <FlowsSection />
            </div>
            <div className={COLUMN}>
              <MovementsSection />
            </div>
            <div className={COLUMN}>
              <QuickEntry />
            </div>
          </div>
        </QuickEntryProvider>
      )}
    </div>
  );
}
