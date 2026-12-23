"use client";

import { QueryState } from "@/components/QueryState";
import { Card } from "@/components/ui/Card";
import { formatTimestamp } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { CODE, FACTS } from "./styles";

/** The workbook this ledger was made from. The checksum tells whether a file at hand is that very one. */
export function ImportHistory() {
  const { ledgerId } = useCurrentLedger();
  const imports = trpc.workbook.imports.list.useQuery({ ledgerId });
  return (
    <Card title="Origen de este libro">
      <QueryState query={imports} loadingLabel="Cargando el origen de este libro" errorTitle="No se pudo cargar el origen de este libro">
        {(records) =>
          records.length === 0 ? (
            <p>Este libro no se importó de un archivo de Excel.</p>
          ) : (
            records.map((record) => (
              <dl key={record.id} className={FACTS}>
                <dt>Importado</dt>
                <dd>{formatTimestamp(record.importedAt)}</dd>
                <dt>Código de exportación</dt>
                <dd className={CODE}>{record.exportCode}</dd>
                <dt>Suma de verificación del archivo (SHA-256)</dt>
                <dd className={CODE}>{record.fileHash}</dd>
              </dl>
            ))
          )
        }
      </QueryState>
    </Card>
  );
}
