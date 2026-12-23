"use client";

import { Form } from "@/components/Form";
import { Button } from "@/components/ui/Button";
import { useForm } from "@/lib/forms/useForm";
import { ImportFailed } from "../../../ImportFailed";
import type { ImportConfirmProps } from "./types";
import { confirmSchema } from "./utils";

export function ImportConfirm({ onConfirm, onBack }: ImportConfirmProps) {
  const form = useForm({ schema: confirmSchema, initial: {}, onSubmit: onConfirm });
  return (
    <Form
      label="Import"
      submitLabel="Import"
      onSubmit={form.submit}
      isSubmitting={form.isSubmitting}
      error={form.formError !== undefined && <ImportFailed reason={form.formError} />}
      actions={
        <Button variant="ghost" isDisabled={form.isSubmitting} onPress={onBack}>
          Choose another file
        </Button>
      }
    >
      <p>The new ledger is added to yours. The ones you have stay as they are.</p>
    </Form>
  );
}
