"use client";

import { useLedgerIdParam } from "@/lib/ledger/currentLedger";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { CONTENT_ID } from "./consts";
import { useNavigationToggle } from "./hooks";
import { BODY, MAIN, SHELL, SKIP_LINK } from "./styles";
import type { AppShellProps } from "./types";

export function AppShell({ children }: AppShellProps) {
  const ledgerId = useLedgerIdParam();
  const navigation = useNavigationToggle();
  return (
    <div className={SHELL}>
      <a href={`#${CONTENT_ID}`} className={SKIP_LINK}>
        Saltar al contenido
      </a>
      <TopBar navigation={ledgerId === undefined ? undefined : navigation} />
      <div className={BODY}>
        {ledgerId !== undefined && <Sidebar id={navigation.id} ledgerId={ledgerId} isOpen={navigation.isOpen} onNavigate={navigation.close} />}
        <main id={CONTENT_ID} tabIndex={-1} className={MAIN}>
          {children}
        </main>
      </div>
    </div>
  );
}
