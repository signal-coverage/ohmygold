"use client";

import { Alert } from "@/components/ui/Alert";
import { countText, formatTimestamp } from "@/lib/format";
import { FindingsTable } from "../FindingsTable";
import { FACTS, HASH, NOTE } from "./styles";
import type { IntegrityReportProps } from "./types";

/** The result of a check and exactly which history it read. */
export function IntegrityReport({ report, checkedAt, accounts }: IntegrityReportProps) {
  const { findings, checkedEntries, auditHead } = report;
  return (
    <>
      {findings.length === 0 ? (
        <Alert tone="success" title="Sin hallazgos">
          Todo lo verificado está como corresponde.
        </Alert>
      ) : (
        <>
          <Alert tone="danger" title={findings.length === 1 ? "Se encontró 1 problema" : `Se encontraron ${countText(findings.length)} problemas`}>
            No confíe en los informes hasta entenderlos.
          </Alert>
          <FindingsTable findings={findings} accounts={accounts} />
        </>
      )}
      <dl className={FACTS}>
        <dt>Asientos verificados</dt>
        <dd>{countText(checkedEntries)}</dd>
        <dt>Fin del registro de auditoría</dt>
        <dd>{auditHead === undefined ? "Vacío" : `Fila ${countText(auditHead.seq)}`}</dd>
        {auditHead !== undefined && (
          <>
            <dt>Hash de esa fila</dt>
            <dd className={HASH}>{auditHead.hash}</dd>
          </>
        )}
      </dl>
      <p className={NOTE}>{`Verificado el ${formatTimestamp(checkedAt)}. No incluye cambios posteriores. Guarde el hash: si alguna vez es distinto para la misma fila, el historial fue modificado.`}</p>
    </>
  );
}
