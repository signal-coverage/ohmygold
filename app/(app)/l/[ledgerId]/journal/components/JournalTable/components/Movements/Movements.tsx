"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { EQUIVALENT, LIST, MOVEMENT } from "./styles";
import type { MovementsProps } from "./types";

/** What each account gained or lost, with its value in the ledger's currency when that is another one. */
export function Movements({ postings }: MovementsProps) {
  const functional = useCurrentLedger().ledger.functionalCurrency;
  return (
    <ul className={LIST}>
      {postings.map((posting, index) => (
        <li key={index} className={MOVEMENT}>
          <span>{posting.accountName}</span>
          <span>
            <LedgerAmount value={posting.amount} currency={posting.currency} signDisplay="always" />
            {posting.currency !== functional && (
              <span className={EQUIVALENT}>
                {" = "}
                <LedgerAmount value={posting.functionalAmount} currency={functional} signDisplay="always" />
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
