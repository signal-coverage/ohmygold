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
      label="Archivar"
      submitLabel="Archivar para siempre"
      submitVariant="danger"
      onSubmit={form.submit}
      isSubmitting={form.isSubmitting}
      readOnlyReason={disabledReason}
      error={form.formError}
      actions={
        <Button variant="ghost" onPress={onDone}>
          Cancelar
        </Button>
      }
    >
      <p>Nadie podrá volver a agregar ni modificar nada en este libro. No se puede deshacer.</p>
      <TextField
        label="Nombre del libro"
        value={form.values.name}
        onChange={(name) => form.setField("name", name)}
        description={`Escriba "${ledgerName}" para confirmar.`}
        errorMessage={form.errors.name}
        isRequired
      />
    </Form>
  );
}
