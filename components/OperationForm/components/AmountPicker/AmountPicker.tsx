"use client";

import { MoneyField } from "@/components/MoneyField";
import { TextField } from "@/components/ui/TextField";
import type { AmountPickerProps } from "./types";

/** One of the form's amounts. Its currency comes from an account, so it waits for that account. */
export function AmountPicker({ form, field, label, currency, description, isOptional = false }: AmountPickerProps) {
  const value = form.values[field];
  const onChange = (text: string) => form.setField(field, text);
  if (currency === undefined) {
    return <TextField label={label} value={value} onChange={onChange} description="Choose the account first: it decides the currency." errorMessage={form.errors[field]} isDisabled />;
  }
  return (
    <MoneyField
      label={label}
      currency={currency.code}
      scale={currency.scale}
      value={value}
      onChange={onChange}
      description={description}
      errorMessage={form.errors[field]}
      isRequired={!isOptional}
    />
  );
}
