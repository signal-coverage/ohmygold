"use client";

import { Select } from "@/components/ui/Select";
import { COST_OPTIONS } from "../../consts";
import type { OperationFieldsProps } from "../../types";
import { currencyOf, isForeign, mainAccounts } from "../../utils";
import { AccountPicker } from "../AccountPicker";
import { AmountPicker } from "../AmountPicker";

export function OpeningBalanceFields({ form, book }: OperationFieldsProps) {
  const { values, errors, setField } = form;
  const currency = currencyOf(values.accountId, book);
  return (
    <>
      <AccountPicker form={form} book={book} field="accountId" label="Account" offered={mainAccounts("OPENING_BALANCE", book)} />
      <AmountPicker form={form} field="amount" label="Amount" currency={currency} description="For a debt, the amount you owe." />
      {isForeign(currency, book) && (
        <Select
          label={`Cost in ${book.functional.code}`}
          description="Decides the gain or loss when this money is spent or converted."
          options={COST_OPTIONS}
          value={values.costKind}
          onChange={(kind) => setField("costKind", kind)}
          errorMessage={errors.costKind}
          isRequired
        />
      )}
      {isForeign(currency, book) && values.costKind === "EXPLICIT" && (
        <AmountPicker form={form} field="cost" label="What it cost" currency={book.functional} description="For the whole amount, not per unit." />
      )}
    </>
  );
}
