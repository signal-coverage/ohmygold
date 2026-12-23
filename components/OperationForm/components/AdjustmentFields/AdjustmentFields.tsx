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
      <AccountPicker form={form} book={book} field="accountId" label="Cuenta" offered={mainAccounts("ADJUSTMENT", book)} />
      <Select
        label="El saldo debe"
        options={DIRECTION_OPTIONS}
        value={values.direction}
        onChange={(direction) => setField("direction", direction)}
        errorMessage={errors.direction}
        isRequired
      />
      <AmountPicker form={form} field="amount" label="Importe" currency={currencyOf(values.accountId, book)} description="La diferencia, no el saldo nuevo." />
      <TextField
        label="Motivo"
        description="Los informes muestran los ajustes como una diferencia sin conciliar."
        value={values.reason}
        onChange={(reason) => setField("reason", reason)}
        errorMessage={errors.reason}
        isRequired
      />
    </>
  );
}
