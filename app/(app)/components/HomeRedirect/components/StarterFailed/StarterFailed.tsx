"use client";

import { TextLink } from "@/components/TextLink";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { submitErrorMessage } from "@/lib/forms/errors";
import { ACTIONS } from "./styles";
import type { StarterFailedProps } from "./types";

/** A newcomer's wallet could not be prepared: try again, or make a ledger by hand. */
export function StarterFailed({ error, onRetry }: StarterFailedProps) {
  return (
    <Alert
      tone="danger"
      title="No se pudo preparar su billetera"
      action={
        <div className={ACTIONS}>
          <TextLink href="/ledgers/new">Crear un libro</TextLink>
          <Button size="sm" variant="secondary" onPress={onRetry}>
            Reintentar
          </Button>
        </div>
      }
    >
      {submitErrorMessage(error)}
    </Alert>
  );
}
