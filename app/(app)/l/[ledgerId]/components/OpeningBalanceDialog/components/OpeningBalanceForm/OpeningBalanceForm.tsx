"use client";

import { Form } from "@/components/Form";
import { MoneyField } from "@/components/MoneyField";
import { TextField } from "@/components/ui/TextField";
import { useOpeningBalanceForm } from "./hooks";
import type { OpeningBalanceFormProps } from "./types";

export function OpeningBalanceForm(props: OpeningBalanceFormProps) {
  const { form, currency, isForeign, functional, readOnlyReason } = useOpeningBalanceForm(props);
  return (
    <Form
      label="Saldo inicial"
      submitLabel="Guardar"
      onSubmit={() => void form.submit()}
      isSubmitting={form.isSubmitting}
      readOnlyReason={readOnlyReason}
      error={form.formError}
    >
      <p>Cuánto había en la cuenta antes de lo que registre aquí.</p>
      <MoneyField
        label="Importe"
        currency={currency.code}
        scale={currency.scale}
        value={form.values.amount}
        onChange={(amount) => form.setField("amount", amount)}
        errorMessage={form.errors.amount}
        isRequired
      />
      {isForeign && (
        <TextField
          label="Valor del cambio"
          inputMode="decimal"
          value={form.values.rate}
          onChange={(rate) => form.setField("rate", rate)}
          description={`Cuántos ${functional} le costó cada ${currency.code}.`}
          errorMessage={form.errors.rate}
          isRequired
        />
      )}
    </Form>
  );
}
