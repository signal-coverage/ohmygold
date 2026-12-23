"use client";

import { Select } from "@/components/ui/Select";
import { accountOptions } from "@/lib/accounts/options";
import type { AccountPickerProps } from "./types";

/** One of the form's accounts or categories. */
export function AccountPicker({ form, book, field, label, offered }: AccountPickerProps) {
  return (
    <Select
      label={label}
      options={accountOptions(offered, book.accounts)}
      value={form.values[field]}
      onChange={(id) => form.setField(field, id)}
      errorMessage={form.errors[field]}
      isRequired
    />
  );
}
