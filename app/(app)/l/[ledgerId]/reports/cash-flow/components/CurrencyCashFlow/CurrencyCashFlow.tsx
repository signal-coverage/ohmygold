"use client";

import { MonthTable } from "@/components/MonthTable";
import { COLUMNS } from "./consts";
import { HEADING, SECTION } from "./styles";
import type { CurrencyCashFlowProps } from "./types";

/** How one currency's money went from each month's opening balance to its closing one. */
export function CurrencyCashFlow({ currency, months, total }: CurrencyCashFlowProps) {
  return (
    <section className={SECTION}>
      <h2 className={HEADING}>{currency}</h2>
      <MonthTable label={`Flujo de fondos en ${currency}`} currency={currency} columns={COLUMNS} months={months} total={total} />
    </section>
  );
}
