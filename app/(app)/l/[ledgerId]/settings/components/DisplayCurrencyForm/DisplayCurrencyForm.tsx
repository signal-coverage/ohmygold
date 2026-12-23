"use client";

import { Form } from "@/components/Form";
import { Select } from "@/components/ui/Select";
import { useDisplayCurrencyForm } from "./hooks";

/** Not read-only for a viewer or in an archived ledger: it is the reader's own preference, not part of the books. */
export function DisplayCurrencyForm() {
  const { form, options } = useDisplayCurrencyForm();
  return (
    <Form label="Display currency" submitLabel="Save display currency" onSubmit={form.submit} isSubmitting={form.isSubmitting} error={form.formError}>
      <Select
        label="Display currency"
        options={options}
        value={form.values.currency}
        onChange={(currency) => form.setField("currency", currency)}
        errorMessage={form.errors.currency}
        isRequired
      />
    </Form>
  );
}
