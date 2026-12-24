"use client";

import { useId } from "react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { Badge } from "@/components/ui/Badge";
import { useMoneyText } from "@/lib/wallet/hooks";
import { AMOUNT, NAME, ROW, WHAT } from "./styles";
import type { CategoryRowProps } from "./types";

export function CategoryRow({ category: { name, amount, percent }, currency }: CategoryRowProps) {
  const nameId = useId();
  const money = useMoneyText();
  return (
    <li aria-labelledby={nameId} className={ROW}>
      <CategoryIcon name={name} />
      <div className={WHAT}>
        <span id={nameId} className={NAME}>
          {name}
        </span>
        <span className={AMOUNT}>{money(amount, currency)}</span>
      </div>
      <Badge>{`${percent}%`}</Badge>
    </li>
  );
}
