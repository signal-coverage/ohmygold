"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { Table } from "@/components/ui/Table";
import { KIND_HEADINGS } from "@/lib/accounts/labels";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { GROUP, GROUPS, HEADING, NOTE } from "./styles";
import type { BalancesTableProps } from "./types";
import { balanceGroups } from "./utils";

/** The balance of each account of the user, by kind. */
export function BalancesTable({ lines, accounts }: BalancesTableProps) {
  const { functionalCurrency } = useCurrentLedger().ledger;
  return (
    <div className={GROUPS}>
      {balanceGroups(lines, accounts).map(({ kind, rows }) => (
        <section key={kind} className={GROUP}>
          <h2 className={HEADING}>{KIND_HEADINGS[kind]}</h2>
          <Table
            label={KIND_HEADINGS[kind]}
            rows={rows}
            rowKey={(row) => row.accountId}
            columns={[
              { id: "account", header: "Cuenta", isRowHeader: true, cell: (row) => row.label },
              { id: "native", header: "Saldo", align: "end", cell: (row) => <LedgerAmount value={row.native} currency={row.currency} /> },
              {
                id: "functional",
                header: `Valor contable (${functionalCurrency})`,
                align: "end",
                cell: (row) => <LedgerAmount value={row.functional} currency={functionalCurrency} isCurrencyHidden />,
              },
            ]}
          />
        </section>
      ))}
      <p className={NOTE}>El valor contable usa el tipo de cambio con el que se registró cada operación. El patrimonio neto usa los últimos tipos de cambio, por lo que pueden diferir.</p>
    </div>
  );
}
