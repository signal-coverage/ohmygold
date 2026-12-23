import { BASIS } from "./styles";
import type { ReportBasisProps } from "./types";
import { ratesText } from "./utils";

/** What a report's figures rest on. No figure is shown without it. */
export function ReportBasis({ children, rates }: ReportBasisProps) {
  return <p className={BASIS}>{rates === undefined ? children : `${children} ${ratesText(rates)}`}</p>;
}
