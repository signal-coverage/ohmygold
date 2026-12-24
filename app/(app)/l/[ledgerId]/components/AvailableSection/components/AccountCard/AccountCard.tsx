"use client";

import { useId } from "react";
import { useMoneyText } from "@/lib/wallet/hooks";
import { BALANCE, CARD, NAME } from "./styles";
import type { AccountCardProps } from "./types";

export function AccountCard({ account }: AccountCardProps) {
  const nameId = useId();
  const money = useMoneyText();
  return (
    <li aria-labelledby={nameId} className={CARD}>
      <span id={nameId} className={NAME}>
        {account.name}
      </span>
      <span className={BALANCE}>{money(account.balance, account.currency)}</span>
    </li>
  );
}
