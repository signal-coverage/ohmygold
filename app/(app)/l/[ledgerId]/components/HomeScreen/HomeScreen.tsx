"use client";

import { useAuth } from "@clerk/nextjs";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/Button";
import { useWalletOverview } from "@/lib/wallet/hooks";
import { FirstSteps } from "../FirstSteps";
import { QuickEntryProvider } from "../QuickEntry";
import { SectionBoard, useHomeLayout } from "../SectionBoard";
import { SECTIONS } from "./consts";
import { home } from "./styles";

export function HomeScreen() {
  const overview = useWalletOverview();
  const { userId } = useAuth();
  const { layout, move, reset, isDefault } = useHomeLayout(userId);
  // Without an account that holds money there is nothing to show yet. Until that is known, each section says it loads.
  const hasNoMoneyAccounts = overview.data?.accounts.length === 0;
  return (
    <div className={home({ fillsWindow: !hasNoMoneyAccounts })}>
      <PageHeader
        title="Inicio"
        actions={
          !hasNoMoneyAccounts && (
            <Button variant="secondary" size="sm" isDisabled={isDefault} onPress={reset}>
              Restablecer
            </Button>
          )
        }
      />
      {hasNoMoneyAccounts ? (
        <FirstSteps />
      ) : (
        <QuickEntryProvider>
          <SectionBoard layout={layout} sections={SECTIONS} onMove={move} />
        </QuickEntryProvider>
      )}
    </div>
  );
}
