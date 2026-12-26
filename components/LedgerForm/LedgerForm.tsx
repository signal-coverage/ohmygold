"use client";

import { Form } from "@/components/Form";
import { TextField } from "@/components/ui/TextField";
import { useLedgerForm } from "./hooks";

export function LedgerForm() {
  const { form } = useLedgerForm();
  const { values, errors, setField } = form;
  return (
    <Form label="Nuevo libro" submitLabel="Crear libro" onSubmit={form.submit} isSubmitting={form.isSubmitting} error={form.formError}>
      <TextField label="Nombre" value={values.name} onChange={(name) => setField("name", name)} errorMessage={errors.name} isRequired />
    </Form>
  );
}
