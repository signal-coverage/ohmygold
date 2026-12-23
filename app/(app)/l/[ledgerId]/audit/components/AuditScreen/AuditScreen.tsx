"use client";

import { ErrorState } from "@/components/ErrorState";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/Button";
import { submitErrorMessage } from "@/lib/forms/errors";
import { IntegrityReport } from "../IntegrityReport";
import { useAuditScreen } from "./hooks";
import { SCREEN } from "./styles";

export function AuditScreen() {
  const { check, accounts } = useAuditScreen();
  return (
    <div className={SCREEN}>
      <PageHeader
        title="Auditoría"
        description="Vuelve a leer todo el libro y lo verifica: cada asiento cuadra, cada anulación refleja su original, cada saldo declarado coincide y nadie alteró el registro de auditoría."
        actions={
          <Button isLoading={check.isFetching} onPress={() => void check.refetch()}>
            Verificar la contabilidad ahora
          </Button>
        }
      />
      {check.error !== null && <ErrorState title="No se pudo verificar la contabilidad" message={submitErrorMessage(check.error)} />}
      {check.error === null && check.data === undefined && <p>La contabilidad todavía no se verificó.</p>}
      {check.error === null && check.data !== undefined && <IntegrityReport report={check.data} checkedAt={new Date(check.dataUpdatedAt).toISOString()} accounts={accounts} />}
    </div>
  );
}
