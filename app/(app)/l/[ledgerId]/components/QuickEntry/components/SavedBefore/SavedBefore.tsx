"use client";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { WAY_OUT } from "./styles";
import type { SavedBeforeProps } from "./types";

/**
 * An attempt was saved but its reply never arrived, and the draft changed since. Recording it too must be the person's
 * choice: saying it is another movement saves nothing yet, so a second press of "Guardar" stands between them and a duplicate.
 */
export function SavedBefore({ form }: SavedBeforeProps) {
  function treatAsAnother() {
    form.renewKey();
    form.clearError();
  }
  return (
    <Alert tone="danger" title={form.formError ?? ""}>
      <span>Si es un movimiento distinto, confírmelo y después pulse «Guardar» para registrarlo. Antes puede revisar la lista de movimientos.</span>
      <span className={WAY_OUT}>
        <Button variant="secondary" size="sm" onPress={treatAsAnother}>
          Es un movimiento distinto
        </Button>
      </span>
    </Alert>
  );
}
