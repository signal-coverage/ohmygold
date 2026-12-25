"use client";

import { useMoneyText } from "@/lib/wallet/hooks";
import { CategoryRow } from "./components/CategoryRow";
import { Donut } from "./components/Donut";
import { GROUP, LIST, TOTAL } from "./styles";
import type { CurrencySpendingProps } from "./types";

export function CurrencySpending({ spending: { currency, total, categories } }: CurrencySpendingProps) {
  const money = useMoneyText();
  return (
    <div className={GROUP}>
      <Donut categories={categories} />
      <p className={TOTAL}>{money(total, currency)}</p>
      <ul className={LIST}>
        {categories.map((category) => (
          <CategoryRow key={category.categoryId} category={category} currency={currency} />
        ))}
      </ul>
    </div>
  );
}
