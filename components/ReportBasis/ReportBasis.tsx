import { formatLocalDate } from "@/lib/format";
import { BASIS } from "./styles";
import type { ReportBasisProps } from "./types";
import { ratesText } from "./utils";

/** What a report's figures rest on. No figure is shown without it. */
export function ReportBasis({ children, rates, recorded }: ReportBasisProps) {
  const sentences = [children, rates && ratesText(rates), recorded && `Según lo registrado al final del ${formatLocalDate(recorded)}.`];
  return <p className={BASIS}>{sentences.filter(Boolean).join(" ")}</p>;
}
