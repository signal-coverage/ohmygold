"use client";

import { Table } from "@/components/ui/Table";
import { FINDING_LABELS, findingText } from "@/lib/integrity/findings";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { CODE, ID, PROBLEM } from "./styles";
import type { FindingsTableProps } from "./types";
import { findingRows } from "./utils";

export function FindingsTable({ findings, accounts }: FindingsTableProps) {
  const { ledger, currencies } = useCurrentLedger();
  return (
    <Table
      label="Findings"
      rows={findingRows(findings, accounts, currencies)}
      rowKey={(row) => row.key}
      columns={[
        {
          id: "problem",
          header: "Problem",
          isRowHeader: true,
          cell: ({ finding }) => (
            <span className={PROBLEM}>
              <span>{FINDING_LABELS[finding.code]}</span>
              <span className={CODE}>{finding.code}</span>
            </span>
          ),
        },
        { id: "account", header: "Account", cell: (row) => row.account },
        { id: "entry", header: "Entry", cell: ({ finding }) => <span className={ID}>{finding.entryId ?? "None"}</span> },
        { id: "details", header: "Details", cell: ({ finding, currency }) => findingText(finding, currency, ledger.timezone) },
      ]}
    />
  );
}
