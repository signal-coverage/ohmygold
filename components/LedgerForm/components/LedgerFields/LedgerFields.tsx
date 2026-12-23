"use client";

import { Form } from "@/components/Form";
import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { useLedgerForm } from "./hooks";
import type { LedgerFieldsProps } from "./types";
import { currencyOptions } from "./utils";

export function LedgerFields({ currencies }: LedgerFieldsProps) {
  const { form, timezones } = useLedgerForm(currencies);
  const { values, errors, setField } = form;
  return (
    <Form label="New ledger" submitLabel="Create ledger" onSubmit={form.submit} isSubmitting={form.isSubmitting} error={form.formError}>
      <TextField label="Name" value={values.name} onChange={(name) => setField("name", name)} errorMessage={errors.name} isRequired />
      <Select
        label="Functional currency"
        description="The books are kept in this currency. It cannot be changed later. You can read reports in another one at any time."
        options={currencyOptions(currencies)}
        value={values.functionalCurrency}
        onChange={(code) => setField("functionalCurrency", code)}
        errorMessage={errors.functionalCurrency}
        isRequired
      />
      <Select
        label="Timezone"
        description="Decides the date of each operation."
        options={timezones}
        value={values.timezone}
        onChange={(timezone) => setField("timezone", timezone)}
        errorMessage={errors.timezone}
        isRequired
      />
    </Form>
  );
}
