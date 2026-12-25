"use client";

import { DuplicateWarning } from "@/components/DuplicateWarning";
import { OperationForm } from "@/components/OperationForm";
import { PageHeader } from "@/components/PageHeader";
import { QueryState } from "@/components/QueryState";
import { TextLink } from "@/components/TextLink";
import { Alert } from "@/components/ui/Alert";
import { holdingAccounts } from "@/lib/accounts/options";
import { OperationTypePicker } from "../OperationTypePicker";
import { useNewOperation } from "./hooks";
import { SCREEN } from "./styles";

export function NewOperationScreen() {
  const { accounts, categories, type, changeType, record, recorded, accountsPath, journalPath } = useNewOperation();
  return (
    <div className={SCREEN}>
      <PageHeader title="Nueva operación" description="Una vez registrada, una operación no se edita: se anula o se corrige desde Movimientos." />
      {recorded?.warnings.length === 0 && (
        <Alert tone="success" title="Operación registrada" action={<TextLink href={journalPath}>Abrir Movimientos</TextLink>} />
      )}
      {recorded !== undefined && recorded.warnings.length > 0 && <DuplicateWarning journalPath={journalPath} />}
      <QueryState query={accounts} loadingLabel="Cargando cuentas" errorTitle="No se pudieron cargar las cuentas">
        {(list) =>
          holdingAccounts(list, ["ASSET", "LIABILITY"]).length === 0 ? (
            <Alert tone="info" title="Todavía no hay una cuenta en la que registrar" action={<TextLink href={accountsPath}>Crear una cuenta</TextLink>}>
              Una operación mueve dinero hacia o desde una cuenta, como una cuenta bancaria o el efectivo.
            </Alert>
          ) : (
            <OperationTypePicker type={type} onChange={changeType}>
              <QueryState query={categories} loadingLabel="Cargando categorías" errorTitle="No se pudieron cargar las categorías">
                {(filed) => <OperationForm key={type} type={type} accounts={list} categories={filed} submitLabel="Registrar operación" onSubmit={record} />}
              </QueryState>
            </OperationTypePicker>
          )
        }
      </QueryState>
    </div>
  );
}
