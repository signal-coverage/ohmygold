"use client";

import { DateTimeField } from "@/components/DateTimeField";
import { Form } from "@/components/Form";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { useRateForm } from "./hooks";
import type { RateFormProps } from "./types";

export function RateForm({ rates, start, onDone }: RateFormProps) {
  const { form, timezone, defaultRateSource, readOnlyReason, chooseTarget, currencyOptions, targetOptions } = useRateForm({ rates, start, onDone });
  const { values, errors, setField } = form;
  return (
    <Form
      label="Exchange rate"
      submitLabel="Save rate"
      onSubmit={form.submit}
      isSubmitting={form.isSubmitting}
      readOnlyReason={readOnlyReason}
      error={form.formError}
      actions={
        <Button variant="ghost" onPress={onDone}>
          Cancel
        </Button>
      }
    >
      {targetOptions.length > 0 && (
        <Checkbox label="This corrects a rate already in the list" isSelected={values.isCorrection} onChange={(isCorrection) => setField("isCorrection", isCorrection)} />
      )}
      {values.isCorrection ? (
        <Select label="Rate to correct" options={targetOptions} value={values.supersedesId} onChange={chooseTarget} errorMessage={errors.supersedesId} isRequired />
      ) : (
        <>
          <Select label="Currency" options={currencyOptions} value={values.base} onChange={(base) => setField("base", base)} errorMessage={errors.base} isRequired />
          <Select label="Priced in" options={currencyOptions} value={values.quote} onChange={(quote) => setField("quote", quote)} errorMessage={errors.quote} isRequired />
        </>
      )}
      <TextField
        label="Rate"
        inputMode="decimal"
        value={values.rate}
        onChange={(rate) => setField("rate", rate)}
        description={values.base !== null && values.quote !== null ? `How many ${values.quote} one ${values.base} is worth.` : undefined}
        errorMessage={errors.rate}
        isRequired
      />
      <DateTimeField label="In force since" value={values.at} onChange={(at) => setField("at", at)} timezone={timezone} errorMessage={errors.at} isRequired />
      {!values.isCorrection && (
        <TextField
          label="Source"
          value={values.source}
          onChange={(source) => setField("source", source)}
          description={`This ledger values its operations only with rates from "${defaultRateSource}".`}
          errorMessage={errors.source}
          isRequired
        />
      )}
    </Form>
  );
}
