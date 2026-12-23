import type { Rate } from "../RatesScreen/types";

export interface RateTableProps {
  rates: readonly Rate[];
  onCorrect: (rate: Rate) => void;
}
