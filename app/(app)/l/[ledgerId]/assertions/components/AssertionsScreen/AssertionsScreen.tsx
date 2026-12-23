"use client";

import { PageHeader } from "@/components/PageHeader";
import { QueryState } from "@/components/QueryState";
import { TextLink } from "@/components/TextLink";
import { Alert } from "@/components/ui/Alert";
import { holdingAccounts } from "@/lib/accounts/options";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ledgerPath } from "@/lib/ledger/routes";
import { trpc } from "@/lib/trpc/client";
import { AssertionForm } from "../AssertionForm";
import { SCREEN } from "./styles";

export function AssertionsScreen() {
  const { ledgerId } = useCurrentLedger();
  const accounts = trpc.account.list.useQuery({ ledgerId });
  return (
    <div className={SCREEN}>
      <PageHeader title="Saldos declarados" description="Indique cuánto tenía realmente una cuenta en un momento, según un resumen o un recuento, y vea si la contabilidad coincide. No mueve dinero." />
      <QueryState query={accounts} loadingLabel="Cargando cuentas" errorTitle="No se pudieron cargar las cuentas">
        {(list) =>
          holdingAccounts(list, ["ASSET", "LIABILITY"]).length === 0 ? (
            <Alert tone="info" title="Todavía no hay una cuenta para la cual declarar un saldo" action={<TextLink href={ledgerPath(ledgerId, "/accounts")}>Crear una cuenta</TextLink>} />
          ) : (
            <AssertionForm accounts={list} />
          )
        }
      </QueryState>
    </div>
  );
}
