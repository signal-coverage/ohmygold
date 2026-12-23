import { Alert } from "@/components/ui/Alert";
import type { ImportFailedProps } from "./types";

/** An import that ended without an answer, or with a refusal that may pass. */
export function ImportFailed({ reason }: ImportFailedProps) {
  return (
    <Alert tone="danger" title={reason}>
      Reintentar es seguro: si la importación llegó a terminar, el servidor la encuentra en lugar de repetirla.
    </Alert>
  );
}
