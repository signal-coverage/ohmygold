"use client";

import { AmountText } from "@/components/AmountText";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { EQUIVALENT, LIST, MOVEMENT } from "./styles";
import type { MovementsProps } from "./types";

/** What each account gained or lost, with its value in the ledger's currency when that is another one. */
export function Movements({ postings }: MovementsProps) {
  const { ledger, currencies } = useCurrentLedger();
  const scaleOf = (code: string) => currencies.find((c) => c.code === code)?.scale ?? 0;
  const functional = ledger.functionalCurrency;
  return (
    <ul className={LIST}>
      {postings.map((posting, index) => (
        <li key={index} className={MOVEMENT}>
          <span>{posting.accountName}</span>
          <span>
            <AmountText value={posting.amount} scale={scaleOf(posting.currency)} currency={posting.currency} signDisplay="always" />
            {posting.currency !== functional && (
              <span className={EQUIVALENT}>
                {" = "}
                <AmountText value={posting.functionalAmount} scale={scaleOf(functional)} currency={functional} signDisplay="always" />
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
