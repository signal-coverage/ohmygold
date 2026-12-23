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

export function AccountsScreen() {
  const { accounts, readOnlyReason, showClosed, setShowClosed, creation } = useAccountsScreen();
  return (
    <div className={SCREEN}>
      <PageHeader
        title="Cuentas"
        description="Dónde está su dinero y las categorías de las que viene y a las que va."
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
                Las de abajo mantienen la contabilidad en orden y vienen con cada libro. Agregue dónde está su dinero y las categorías que usa.
              </Alert>
            )}
            <Checkbox label="Mostrar cuentas cerradas" isSelected={showClosed} onChange={setShowClosed} />
            <AccountTree accounts={list} showClosed={showClosed} />
            <Modal title="Nueva cuenta" isOpen={creation.subject !== undefined} onClose={creation.close}>
              <AccountForm accounts={list} onDone={creation.close} />
            </Modal>
          </>
        )}
      </QueryState>
    </div>
  );
}
