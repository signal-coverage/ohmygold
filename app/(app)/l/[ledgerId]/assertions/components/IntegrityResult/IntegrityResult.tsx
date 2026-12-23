"use client";

import { ErrorState } from "@/components/ErrorState";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { formatTimestamp } from "@/lib/format";
import { submitErrorMessage } from "@/lib/forms/errors";
import { findingText } from "@/lib/integrity/findings";
import { NOTE, RESULT } from "./styles";
import type { IntegrityResultProps } from "./types";
import { elsewhereText } from "./utils";

/** What the last integrity check says about one account. */
export function IntegrityResult({ check, account, currency }: IntegrityResultProps) {
  const { data, error } = check;
  const own = data?.findings.filter((finding) => finding.accountId === account.id) ?? [];
  const elsewhere = (data?.findings.length ?? 0) - own.length;
  return (
    <section aria-label="Última verificación de la contabilidad" className={RESULT}>
      {error !== null && <ErrorState title="No se pudo verificar la contabilidad" message={submitErrorMessage(error)} />}
      {data === undefined && error === null && <p>La contabilidad todavía no se verificó.</p>}
      {data !== undefined && own.length === 0 && <Alert tone="success" title={`No se encontraron errores en ${account.label} y todos los saldos declarados para esa cuenta coinciden.`} />}
      {own.length > 0 && (
        <Alert tone="warning" title={`La contabilidad no coincide en ${account.label}`}>
          <ul>
            {own.map((finding, index) => (
              <li key={index}>{findingText(finding, currency)}</li>
            ))}
          </ul>
        </Alert>
      )}
      {elsewhere > 0 && <p className={NOTE}>{elsewhereText(elsewhere)}</p>}
      {data !== undefined && <p className={NOTE}>{`Verificado el ${formatTimestamp(new Date(check.dataUpdatedAt).toISOString())}. No incluye cambios posteriores.`}</p>}
      <Button variant="secondary" isLoading={check.isFetching} onPress={() => void check.refetch()}>
        Verificar la contabilidad ahora
      </Button>
    </section>
  );
}
