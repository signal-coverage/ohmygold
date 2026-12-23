"use client";

import Link from "next/link";
import { Select } from "@/components/ui/Select";
import { Spinner } from "@/components/ui/Spinner";
import { trpc } from "@/lib/trpc/client";
import { useSwitchLedger } from "./hooks";
import { FIELD, LINK, NOTE, ROW } from "./styles";
import { toOptions } from "./utils";

export function LedgerSwitcher() {
  const { data: ledgers, isError } = trpc.ledger.list.useQuery();
  const { ledgerId, switchTo } = useSwitchLedger();
  return (
    <div className={ROW}>
      {ledgers === undefined && !isError && <Spinner size="sm" label="Loading ledgers" />}
      {ledgers === undefined && isError && <span className={NOTE}>Ledgers could not be loaded</span>}
      {ledgers?.length === 0 && <span className={NOTE}>No ledgers yet</span>}
      {ledgers !== undefined && ledgers.length > 0 && (
        <div className={FIELD}>
          <Select label="Ledger" isLabelHidden placeholder="Choose a ledger" options={toOptions(ledgers)} value={ledgerId ?? null} onChange={switchTo} />
        </div>
      )}
      <Link href="/ledgers/new" className={LINK}>
        New ledger
      </Link>
    </div>
  );
}
