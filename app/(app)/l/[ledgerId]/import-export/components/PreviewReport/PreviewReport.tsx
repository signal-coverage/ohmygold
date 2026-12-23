"use client";

import { Fragment } from "react";
import { LedgerAmount } from "@/components/LedgerAmount";
import { Alert } from "@/components/ui/Alert";
import { Table } from "@/components/ui/Table";
import { countText, formatTimestamp } from "@/lib/format";
import { COUNTS } from "./consts";
import { ACCOUNT, FACTS, KEY, NOTE } from "./styles";
import type { PreviewReportProps } from "./types";

/** What importing the file would create, to compare with where it came from. */
export function PreviewReport({ preview }: PreviewReportProps) {
  const { summary, balances, warnings, functionalCurrency } = preview;
  return (
    <>
      {warnings.length > 0 && (
        <Alert tone="warning" title="Ya importó este archivo">
          {`El ${warnings.map((warning) => formatTimestamp(warning.importedAt)).join("; ")}. Importarlo otra vez crea otro libro con el mismo contenido.`}
        </Alert>
      )}
      <dl className={FACTS}>
        {COUNTS.map(({ label, of }) => (
          <Fragment key={of}>
            <dt>{label}</dt>
            <dd>{countText(summary[of])}</dd>
          </Fragment>
        ))}
      </dl>
      <Table
        label="Saldos después de la importación"
        rows={balances}
        rowKey={(row) => JSON.stringify([row.accountKey, row.currency])}
        emptyContent="Ninguna cuenta tendría saldo."
        columns={[
          {
            id: "account",
            header: "Cuenta",
            isRowHeader: true,
            cell: (row) => (
              <span className={ACCOUNT}>
                <span>{row.accountName}</span>
                <span className={KEY}>{row.accountKey}</span>
              </span>
            ),
          },
          { id: "native", header: "Saldo", align: "end", cell: (row) => <LedgerAmount value={row.native} currency={row.currency} /> },
          { id: "functional", header: "Valor contable", align: "end", cell: (row) => <LedgerAmount value={row.functional} currency={functionalCurrency} /> },
        ]}
      />
      <p className={NOTE}>Son saldos contables: los débitos son positivos, así que los ingresos, las deudas y los saldos iniciales aparecen en negativo.</p>
    </>
  );
}
