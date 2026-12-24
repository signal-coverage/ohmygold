"use client";

import { PageHeader } from "@/components/PageHeader";
import { QueryState } from "@/components/QueryState";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Modal } from "@/components/ui/Modal";
import { AccountForm } from "../AccountForm";
import { AccountTree } from "../AccountTree";
import { useAccountsScreen } from "./hooks";
import { SCREEN } from "./styles";
import { withoutResultAccounts } from "./utils";

export function AccountsScreen() {
  const { accounts, readOnlyReason, showClosed, setShowClosed, creation } = useAccountsScreen();
  return (
    <div className={SCREEN}>
      <PageHeader
        title="Cuentas"
        description="Dónde está su dinero."
        actions={
          <Button onPress={() => creation.open(true)} disabledReason={readOnlyReason}>
            Nueva cuenta
          </Button>
        }
      />
      <QueryState query={accounts} loadingLabel="Cargando cuentas" errorTitle="No se pudieron cargar las cuentas">
        {(list) => (
          <>
            {list.every((account) => account.isSystem) && (
              <Alert tone="info" title="Todavía no tiene cuentas">
                Las cuentas marcadas «Sistema» vienen con cada libro y mantienen la contabilidad en orden. Agregue dónde está su dinero.
              </Alert>
            )}
            <Checkbox label="Mostrar cuentas cerradas" isSelected={showClosed} onChange={setShowClosed} />
            <AccountTree accounts={withoutResultAccounts(list)} showClosed={showClosed} />
            <Modal title="Nueva cuenta" isOpen={creation.subject !== undefined} onClose={creation.close}>
              <AccountForm accounts={list} onDone={creation.close} />
            </Modal>
          </>
        )}
      </QueryState>
    </div>
  );
}
