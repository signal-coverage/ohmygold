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
  const { form, defaultRateSource, readOnlyReason, chooseTarget, currencyOptions, targetOptions } = useRateForm({ rates, start, onDone });
  const { values, errors, setField } = form;
  return (
    <Form
      label="Tipo de cambio"
      submitLabel="Guardar tipo de cambio"
      onSubmit={form.submit}
      isSubmitting={form.isSubmitting}
      readOnlyReason={readOnlyReason}
      error={form.formError}
      actions={
        <Button variant="ghost" onPress={onDone}>
          Cancelar
        </Button>
      }
    >
      {targetOptions.length > 0 && (
        <Checkbox label="Corrige un tipo de cambio que ya está en la lista" isSelected={values.isCorrection} onChange={(isCorrection) => setField("isCorrection", isCorrection)} />
      )}
      {values.isCorrection ? (
        <Select label="Tipo de cambio a corregir" options={targetOptions} value={values.supersedesId} onChange={chooseTarget} errorMessage={errors.supersedesId} isRequired />
      ) : (
        <>
          <Select label="Moneda" options={currencyOptions} value={values.base} onChange={(base) => setField("base", base)} errorMessage={errors.base} isRequired />
          <Select label="Cotizada en" options={currencyOptions} value={values.quote} onChange={(quote) => setField("quote", quote)} errorMessage={errors.quote} isRequired />
        </>
      )}
      <TextField
        label="Cotización"
        inputMode="decimal"
        value={values.rate}
        onChange={(rate) => setField("rate", rate)}
        description={values.base !== null && values.quote !== null ? `Cuántos ${values.quote} vale un ${values.base}.` : undefined}
        errorMessage={errors.rate}
        isRequired
      />
      <DateTimeField label="Vigente desde" value={values.at} onChange={(at) => setField("at", at)} errorMessage={errors.at} isRequired />
      {!values.isCorrection && (
        <TextField
          label="Fuente"
          value={values.source}
          onChange={(source) => setField("source", source)}
          description={`Este libro valúa sus operaciones solo con tipos de cambio de "${defaultRateSource}".`}
          errorMessage={errors.source}
          isRequired
        />
      )}
    </Form>
  );
}
