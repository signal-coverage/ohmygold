"use client";

import { TextLink } from "@/components/TextLink";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { WAYS_OUT } from "./styles";
import type { SavedBeforeProps } from "./types";

/** A submit was saved but its reply never arrived, and the form changed since. Sending it again must be the person's choice. */
export function SavedBefore({ form, journalPath, canRepeat }: SavedBeforeProps) {
  function repeat() {
    form.renewKey();
    form.clearError();
  }
  return (
    <Alert tone="danger" title={form.formError ?? ""}>
      <span className={WAYS_OUT}>
        <TextLink href={journalPath}>Open the journal</TextLink>
        {canRepeat && (
          <Button variant="secondary" size="sm" onPress={repeat}>
            Record this as another operation
          </Button>
        )}
      </span>
    </Alert>
  );
}
