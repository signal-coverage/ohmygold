"use client";

import { Alert } from "@/components/ui/Alert";
import { formatInstant } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { FindingsTable } from "../FindingsTable";
import { FACTS, HASH, NOTE } from "./styles";
import type { IntegrityReportProps } from "./types";
import { countText } from "./utils";

/** The result of a check and exactly which history it read. */
export function IntegrityReport({ report, checkedAt, accounts }: IntegrityReportProps) {
  const { timezone } = useCurrentLedger().ledger;
  const { findings, checkedEntries, auditHead } = report;
  return (
    <>
      {findings.length === 0 ? (
        <Alert tone="success" title="No findings">
          Everything that was checked is as it should be.
        </Alert>
      ) : (
        <>
          <Alert tone="danger" title={findings.length === 1 ? "1 problem was found" : `${countText(findings.length)} problems were found`}>
            Do not rely on the reports until they are understood.
          </Alert>
          <FindingsTable findings={findings} accounts={accounts} />
        </>
      )}
      <dl className={FACTS}>
        <dt>Entries checked</dt>
        <dd>{countText(checkedEntries)}</dd>
        <dt>End of the audit trail</dt>
        <dd>{auditHead === undefined ? "Empty" : `Row ${countText(auditHead.seq)}`}</dd>
        {auditHead !== undefined && (
          <>
            <dt>Hash of that row</dt>
            <dd className={HASH}>{auditHead.hash}</dd>
          </>
        )}
      </dl>
      <p className={NOTE}>{`Checked ${formatInstant(checkedAt, timezone)}. Later changes are not included. Keep the hash: if it ever differs for the same row, the history was changed.`}</p>
    </>
  );
}
