"use client";

import { useMoneyText } from "@/lib/wallet/hooks";
import { TrendLine } from "./components/TrendLine";
import { AMOUNT, INCOME, LABEL, TILE, TREND } from "./styles";
import type { FlowTileProps } from "./types";

export function FlowTile({ label, currency, amount, trend, isIncome = false }: FlowTileProps) {
  const money = useMoneyText();
  return (
    <div className={TILE}>
      <p className={LABEL}>{label}</p>
      <p className={isIncome ? `${AMOUNT} ${INCOME}` : AMOUNT}>{money(amount, currency)}</p>
      <TrendLine amounts={trend} className={isIncome ? INCOME : TREND} />
    </div>
  );
}
