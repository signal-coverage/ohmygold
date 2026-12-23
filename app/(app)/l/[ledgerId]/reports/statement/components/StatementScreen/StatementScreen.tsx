"use client";

import { PageHeader } from "@/components/PageHeader";
import { QueryState } from "@/components/QueryState";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { StatementReport } from "../StatementReport";
import { DESCRIPTION, TITLE } from "../StatementReport/consts";
import { SCREEN } from "./styles";

export function StatementScreen() {
  const { ledgerId } = useCurrentLedger();
  const accounts = trpc.account.list.useQuery({ ledgerId });
  if (accounts.data !== undefined) return <StatementReport accounts={accounts.data} />;
  // The options cannot be read before the accounts are known, but the page already has its name.
  return (
    <div className={SCREEN}>
      <PageHeader title={TITLE} description={DESCRIPTION} />
      <QueryState query={accounts} loadingLabel="Cargando cuentas" errorTitle="No se pudieron cargar las cuentas">
        {() => null}
      </QueryState>
    </div>
  );
}
