"use client";

import { Form } from "@/components/Form";
import { Select } from "@/components/ui/Select";
import { useDisplayCurrencyForm } from "./hooks";

/** Not read-only for a viewer or in an archived ledger: it is the reader's own preference, not part of the books. */
export function DisplayCurrencyForm() {
  const { form, options } = useDisplayCurrencyForm();
  return (
    <Form label="Moneda de visualización" submitLabel="Guardar moneda de visualización" onSubmit={form.submit} isSubmitting={form.isSubmitting} error={form.formError}>
      <Select
        label="Moneda de visualización"
        options={options}
        value={form.values.currency}
        onChange={(currency) => form.setField("currency", currency)}
        errorMessage={form.errors.currency}
        isRequired
      />
    </Form>
  );
}
