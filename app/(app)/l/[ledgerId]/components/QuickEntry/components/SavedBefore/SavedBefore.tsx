"use client";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { WAY_OUT } from "./styles";
import type { SavedBeforeProps } from "./types";

/** An attempt was saved but its reply never arrived, and the draft changed since. Sending it again must be the person's choice. */
export function SavedBefore({ form }: SavedBeforeProps) {
  function repeat() {
    form.renewKey();
    form.clearError();
  }
  return (
    <Alert tone="danger" title={form.formError ?? ""}>
      <span className={WAY_OUT}>
        <Button variant="secondary" size="sm" onPress={repeat}>
          Guardar como otro movimiento
        </Button>
      </span>
    </Alert>
  );
}
