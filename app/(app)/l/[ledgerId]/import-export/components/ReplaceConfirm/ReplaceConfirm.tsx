"use client";

import { Form } from "@/components/Form";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ImportFailed } from "../ImportFailed";
import type { ReplaceConfirmProps } from "./types";
import { replaceSchema } from "./utils";

/** Never read-only: after a lost reply the ledger may already be archived, and sending the same import again is how to find out. */
export function ReplaceConfirm({ onConfirm, onBack }: ReplaceConfirmProps) {
  const { name } = useCurrentLedger().ledger;
  const form = useForm({ schema: replaceSchema(name), initial: { name: "" }, onSubmit: onConfirm });
  return (
    <Form
      label="Import and replace"
      submitLabel="Import and replace"
      submitVariant="danger"
      onSubmit={form.submit}
      isSubmitting={form.isSubmitting}
      error={form.formError !== undefined && <ImportFailed reason={form.formError} />}
      actions={
        <Button variant="ghost" isDisabled={form.isSubmitting} onPress={onBack}>
          Choose another file
        </Button>
      }
    >
      <p>{`The new ledger is created first. Then ${name} is archived: it can still be read, but never changed again. Nothing is deleted. If ${name} changes before that, it is left as it is.`}</p>
      <TextField
        label="Name of the ledger to replace"
        value={form.values.name}
        onChange={(value) => form.setField("name", value)}
        description={`Type "${name}" to confirm.`}
        errorMessage={form.errors.name}
        isRequired
      />
    </Form>
  );
}
