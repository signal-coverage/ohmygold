"use client";

import { TextField } from "@/components/ui/TextField";
import { useAmountError } from "./hooks";
import type { MoneyFieldProps } from "./types";

export function MoneyField({ label, currency, scale, value, onChange, allowNegative, description, errorMessage, isRequired, isDisabled }: MoneyFieldProps) {
  const { error, touch } = useAmountError({ value, currency, scale, allowNegative, errorMessage });
  return (
    <TextField
      label={`${label} (${currency})`}
      // Phone decimal keypads have no minus sign.
      inputMode={allowNegative ? "text" : "decimal"}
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
