"use client";

import { Button } from "@/components/ui/Button";
import { Table } from "@/components/ui/Table";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { JournalEntry } from "../JournalEntry";
import { Movements } from "./components/Movements";
import { ACTIONS } from "./styles";
import type { JournalTableProps } from "./types";

export function JournalTable({ items, reversals, isFiltered, onReverse, onCorrect }: JournalTableProps) {
  const { readOnlyReason } = useCurrentLedger();
  const loaded = new Set(items.map((item) => item.operationId));
  const disabledReason = readOnlyReason ?? (reversals.isComplete ? undefined : "Checking whether it was already reversed.");
  return (
    <Table
      label="Journal"
      rows={items}
      rowKey={(item) => item.entryId}
      emptyContent={isFiltered ? "Nothing matches these filters." : "Nothing has been recorded yet."}
      columns={[
        {
          id: "operation",
          header: "Operation",
          isRowHeader: true,
          cell: (item) => <JournalEntry item={item} reversal={reversals.byOriginal.get(item.operationId)} isLoaded={(operationId) => loaded.has(operationId)} />,
        },
        { id: "movements", header: "Movements (+ debit, - credit)", cell: (item) => <Movements postings={item.postings} /> },
        {
          id: "actions",
          header: "Actions",
          align: "end",
          cell: (item) =>
            item.kind === "POSTING" &&
            !reversals.byOriginal.has(item.operationId) && (
              <div className={ACTIONS}>
                <Button size="sm" variant="ghost" ariaLabel={`Correct ${item.description}`} disabledReason={disabledReason} onPress={() => onCorrect(item)}>
                  Correct
                </Button>
                <Button size="sm" variant="ghost" ariaLabel={`Reverse ${item.description}`} disabledReason={disabledReason} onPress={() => onReverse(item)}>
                  Reverse
                </Button>
              </div>
            ),
        },
      ]}
    />
  );
}
