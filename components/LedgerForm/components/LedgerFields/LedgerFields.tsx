"use client";

import { Form } from "@/components/Form";
import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { useLedgerForm } from "./hooks";
import type { LedgerFieldsProps } from "./types";
import { currencyOptions } from "./utils";

export function LedgerFields({ currencies }: LedgerFieldsProps) {
  const { form } = useLedgerForm(currencies);
  const { values, errors, setField } = form;
  return (
    <Form label="Nuevo libro" submitLabel="Crear libro" onSubmit={form.submit} isSubmitting={form.isSubmitting} error={form.formError}>
      <TextField label="Nombre" value={values.name} onChange={(name) => setField("name", name)} errorMessage={errors.name} isRequired />
      <Select
        label="Moneda funcional"
        description="La contabilidad se lleva en esta moneda. No se puede cambiar después. Puede leer los informes en otra cuando quiera."
        options={currencyOptions(currencies)}
        value={values.functionalCurrency}
        onChange={(code) => setField("functionalCurrency", code)}
        errorMessage={errors.functionalCurrency}
        isRequired
      />
    </Form>
  );
}
