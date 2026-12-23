import { Badge } from "@/components/ui/Badge";
import { LABEL } from "./styles";
import type { PartialLabelProps } from "./types";

/** The name of a figure, marked when the figure leaves something out. */
export function PartialLabel({ children, isIncomplete }: PartialLabelProps) {
  return (
    <span className={LABEL}>
      {children}
      {isIncomplete && <Badge tone="warning">Incompleto</Badge>}
    </span>
  );
}
