"use client";

import { QueryState } from "@/components/QueryState";
import { Card } from "@/components/ui/Card";
import { formatInstant } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { CODE, FACTS } from "./styles";

/** The workbook this ledger was made from. The checksum tells whether a file at hand is that very one. */
export function ImportHistory() {
  const { ledgerId, ledger } = useCurrentLedger();
  const imports = trpc.workbook.imports.list.useQuery({ ledgerId });
  return (
    <Card title="Where this ledger came from">
      <QueryState query={imports} loadingLabel="Loading the origin of this ledger" errorTitle="The origin of this ledger could not be loaded">
        {(records) =>
          records.length === 0 ? (
            <p>This ledger was not imported from a workbook.</p>
          ) : (
            records.map((record) => (
              <dl key={record.id} className={FACTS}>
                <dt>Imported</dt>
                <dd>{formatInstant(record.importedAt, ledger.timezone)}</dd>
                <dt>Export code</dt>
                <dd className={CODE}>{record.exportCode}</dd>
                <dt>File checksum (SHA-256)</dt>
                <dd className={CODE}>{record.fileHash}</dd>
              </dl>
            ))
          )
        }
      </QueryState>
    </Card>
  );
}
