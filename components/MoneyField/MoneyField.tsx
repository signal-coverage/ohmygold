"use client";

import { TextField } from "@/components/ui/TextField";
import { useAmountError } from "./hooks";
import type { MoneyFieldProps } from "./types";

export function MoneyField({ label, currency, scale, value, onChange, description, errorMessage, isRequired, isDisabled }: MoneyFieldProps) {
  const { error, touch } = useAmountError({ value, currency, scale, errorMessage });
  return (
    <TextField
      label={`${label} (${currency})`}
      inputMode="decimal"
      value={value}
      onChange={onChange}
      onBlur={touch}
      description={description}
      errorMessage={error}
      isRequired={isRequired}
      isDisabled={isDisabled}
    />
  );
}
