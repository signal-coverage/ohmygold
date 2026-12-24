import { TextLink } from "@/components/TextLink";
import { Alert } from "@/components/ui/Alert";
import type { DuplicateWarningProps } from "./types";

/** R11: the operation was recorded all the same; only its author knows whether it is one too many. */
export function DuplicateWarning({ journalPath }: DuplicateWarningProps) {
  return (
    <Alert tone="warning" title="Puede que sea un duplicado" action={<TextLink href={journalPath}>Abrir Movimientos</TextLink>}>
      Se registró, pero hay otra operación con la misma cuenta, fecha, importe y descripción. Si sobra una, anúlela en Movimientos.
    </Alert>
  );
}
