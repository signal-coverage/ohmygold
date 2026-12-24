"use client";

import { useId } from "react";
import { Button } from "@/components/ui/Button";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useMoneyText } from "@/lib/wallet/hooks";
import { BALANCE, CARD, NAME, OFFER } from "./styles";
import type { AccountCardProps } from "./types";

export function AccountCard({ account, onOpeningBalance }: AccountCardProps) {
  const nameId = useId();
  const money = useMoneyText();
  const { canWrite } = useCurrentLedger();
  return (
    <li aria-labelledby={nameId} className={CARD}>
      <span id={nameId} className={NAME}>
        {account.name}
      </span>
      <span className={BALANCE}>{money(account.balance, account.currency)}</span>
      {canWrite && !account.hasMovements && (
        <div className={OFFER}>
          <Button variant="secondary" size="sm" onPress={() => onOpeningBalance(account)}>
            Saldo inicial
          </Button>
        </div>
      )}
    </li>
  );
}
