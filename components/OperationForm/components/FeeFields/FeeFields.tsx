"use client";

import { Checkbox } from "@/components/ui/Checkbox";
import { categoriesOf } from "@/lib/accounts/options";
import type { OperationFieldsProps } from "../../types";
import { currencyOf } from "../../utils";
import { AccountPicker } from "../AccountPicker";
import { AmountPicker } from "../AmountPicker";

/** What moving the money cost, taken from the account it leaves on top of the amount moved. */
export function FeeFields({ form, book }: OperationFieldsProps) {
  const { values, setField } = form;
  return (
    <>
      <Checkbox label="Hubo una comisión" isSelected={values.hasFee} onChange={(hasFee) => setField("hasFee", hasFee)} />
      {values.hasFee && (
        <>
          <AmountPicker form={form} field="feeAmount" label="Comisión" currency={currencyOf(values.accountId, book)} description="Se descuenta de la cuenta de la que sale el dinero, además del importe de arriba." />
          <AccountPicker form={form} book={book} field="feeCategoryId" label="Categoría de la comisión" offered={categoriesOf(book.accounts, "EXPENSE")} />
        </>
      )}
    </>
  );
}
