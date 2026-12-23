"use client";

import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { DIRECTION_OPTIONS } from "../../consts";
import type { OperationFieldsProps } from "../../types";
import { currencyOf, mainAccounts } from "../../utils";
import { AccountPicker } from "../AccountPicker";
import { AmountPicker } from "../AmountPicker";

export function AdjustmentFields({ form, book }: OperationFieldsProps) {
  const { values, errors, setField } = form;
  return (
    <>
      <AccountPicker form={form} book={book} field="accountId" label="Account" offered={mainAccounts("ADJUSTMENT", book)} />
      <Select
        label="The balance should go"
        options={DIRECTION_OPTIONS}
        value={values.direction}
        onChange={(direction) => setField("direction", direction)}
        errorMessage={errors.direction}
        isRequired
      />
      <AmountPicker form={form} field="amount" label="Amount" currency={currencyOf(values.accountId, book)} description="The difference, not the new balance." />
      <TextField
        label="Reason"
        description="Reports show adjustments as an unreconciled difference."
        value={values.reason}
        onChange={(reason) => setField("reason", reason)}
        errorMessage={errors.reason}
        isRequired
      />
    </>
  );
}
