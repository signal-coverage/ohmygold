import { Alert } from "@/components/ui/Alert";
import type { ImportFailedProps } from "./types";

/** An import that ended without an answer, or with a refusal that may pass. */
export function ImportFailed({ reason }: ImportFailedProps) {
  return (
    <Alert tone="danger" title={reason}>
      Trying again is safe: if the import did finish, the server finds it instead of repeating it.
    </Alert>
  );
}
