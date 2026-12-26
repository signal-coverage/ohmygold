"use client";

import { MonthTable } from "@/components/MonthTable";
import { CategoryTable } from "../CategoryTable";
import { MONTH_COLUMNS } from "./consts";
import { HEADING, SECTION } from "./styles";
import type { CurrencyReportProps } from "./types";

/** What was earned and spent in one currency, by month and by category. */
export function CurrencyReport(block: CurrencyReportProps) {
  const { currency, months, totals } = block;
  return (
    <section className={SECTION}>
      <h2 className={HEADING}>{currency}</h2>
      <MonthTable label={`Por mes en ${currency}`} currency={currency} columns={MONTH_COLUMNS} months={months} total={totals} />
      <CategoryTable {...block} />
    </section>
  );
}
