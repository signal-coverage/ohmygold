"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { Table } from "@/components/ui/Table";
import { KIND_NAMES } from "./consts";
import { HEADING, SECTION } from "./styles";
import type { NetWorthTableProps } from "./types";

/** What is held in one currency, account by account, and its total. */
export function NetWorthTable({ currency, lines, total }: NetWorthTableProps) {
  const amount = (value: string) => <LedgerAmount value={value} currency={currency} isCurrencyHidden />;
  return (
    <section className={SECTION}>
      <h2 className={HEADING}>{currency}</h2>
      <Table
        label={`Patrimonio neto en ${currency}`}
        rows={lines}
        rowKey={(line) => line.accountId}
        columns={[
          { id: "account", header: "Cuenta", isRowHeader: true, cell: (line) => line.name },
          { id: "kind", header: "Clase", cell: (line) => KIND_NAMES[line.kind] },
          { id: "balance", header: `Saldo (${currency})`, align: "end", cell: (line) => amount(line.balance) },
        ]}
        footer={{ account: "Total", balance: amount(total) }}
      />
    </section>
  );
}
