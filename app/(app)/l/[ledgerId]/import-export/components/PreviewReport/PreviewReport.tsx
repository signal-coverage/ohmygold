"use client";

import { Fragment } from "react";
import { LedgerAmount } from "@/components/LedgerAmount";
import { Alert } from "@/components/ui/Alert";
import { Table } from "@/components/ui/Table";
import { countText, formatInstant } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { COUNTS } from "./consts";
import { ACCOUNT, FACTS, KEY, NOTE } from "./styles";
import type { PreviewReportProps } from "./types";

/** What importing the file would create, to compare with where it came from. */
export function PreviewReport({ preview }: PreviewReportProps) {
  const { timezone } = useCurrentLedger().ledger;
  const { summary, balances, warnings, functionalCurrency } = preview;
  return (
    <>
      {warnings.length > 0 && (
        <Alert tone="warning" title="You already imported this file">
          {`On ${warnings.map((warning) => formatInstant(warning.importedAt, timezone)).join("; ")}. Importing it again creates another ledger with the same content.`}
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
        label="Balances after the import"
        rows={balances}
        rowKey={(row) => JSON.stringify([row.accountKey, row.currency])}
        emptyContent="No account would have a balance."
        columns={[
          {
            id: "account",
            header: "Account",
            isRowHeader: true,
            cell: (row) => (
              <span className={ACCOUNT}>
                <span>{row.accountName}</span>
                <span className={KEY}>{row.accountKey}</span>
              </span>
            ),
          },
          { id: "native", header: "Balance", align: "end", cell: (row) => <LedgerAmount value={row.native} currency={row.currency} /> },
          { id: "functional", header: "Book value", align: "end", cell: (row) => <LedgerAmount value={row.functional} currency={functionalCurrency} /> },
        ]}
      />
      <p className={NOTE}>These are accounting balances: debits are positive, so income, debts and opening balances show as negative.</p>
    </>
  );
}
