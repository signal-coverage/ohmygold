import { formatLocalDate } from "@/lib/format";
import { BASIS } from "./styles";
import type { ReportBasisProps } from "./types";

/** What a report's figures rest on. No figure is shown without it. */
export function ReportBasis({ children, recorded }: ReportBasisProps) {
  const sentences = [children, recorded && `Según lo registrado al final del ${formatLocalDate(recorded)}.`];
  return <p className={BASIS}>{sentences.filter(Boolean).join(" ")}</p>;
}
