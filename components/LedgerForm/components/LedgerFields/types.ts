import type { RouterOutputs } from "@/lib/trpc/client";

export type SystemCurrencies = RouterOutputs["ledger"]["systemCurrencies"];

export interface LedgerFieldsProps {
  currencies: SystemCurrencies;
}

export interface LedgerValues {
  name: string;
  functionalCurrency: string | null;
  timezone: string | null;
}
