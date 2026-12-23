"use client";

import { Form } from "@/components/Form";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { useArchiveForm } from "./hooks";
import type { ArchiveFormProps } from "./types";

export function ArchiveForm({ onDone }: ArchiveFormProps) {
  const { form, ledgerName, disabledReason } = useArchiveForm({ onDone });
  return (
    <Form
      label="Archive"
      submitLabel="Archive forever"
      submitVariant="danger"
      onSubmit={form.submit}
      isSubmitting={form.isSubmitting}
      readOnlyReason={disabledReason}
      error={form.formError}
      actions={
        <Button variant="ghost" onPress={onDone}>
          Cancel
        </Button>
      }
    >
      <p>Nobody will be able to add or change anything in this ledger again. This cannot be undone.</p>
      <TextField
        label="Name of the ledger"
        value={form.values.name}
        onChange={(name) => form.setField("name", name)}
        description={`Type "${ledgerName}" to confirm.`}
        errorMessage={form.errors.name}
        isRequired
      />
    </Form>
  );
}
