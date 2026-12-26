"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { LIST, MOVEMENT } from "./styles";
import type { MovementsProps } from "./types";

/** What each account gained or lost, in its own currency. */
export function Movements({ postings }: MovementsProps) {
  return (
    <ul className={LIST}>
      {postings.map((posting, index) => (
        <li key={index} className={MOVEMENT}>
          <span>{posting.accountName}</span>
          <LedgerAmount value={posting.amount} currency={posting.currency} signDisplay="always" />
        </li>
      ))}
    </ul>
  );
}
