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
      label="Importar"
      submitLabel="Importar"
      onSubmit={form.submit}
      isSubmitting={form.isSubmitting}
      error={form.formError !== undefined && <ImportFailed reason={form.formError} />}
      actions={
        <Button variant="ghost" isDisabled={form.isSubmitting} onPress={onBack}>
          Elegir otro archivo
        </Button>
      }
    >
      <p>El libro nuevo se suma a los suyos. Los que ya tiene quedan como están.</p>
    </Form>
  );
}
