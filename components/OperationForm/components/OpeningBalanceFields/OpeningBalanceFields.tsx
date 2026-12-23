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
      <AccountPicker form={form} book={book} field="accountId" label="Cuenta" offered={mainAccounts("OPENING_BALANCE", book)} />
      <AmountPicker form={form} field="amount" label="Importe" currency={currency} description="En una deuda, el importe que usted debe." />
      {isForeign(currency, book) && (
        <Select
          label={`Costo en ${book.functional.code}`}
          description="Define la ganancia o pérdida cuando este dinero se gaste o se convierta."
          options={COST_OPTIONS}
          value={values.costKind}
          onChange={(kind) => setField("costKind", kind)}
          errorMessage={errors.costKind}
          isRequired
        />
      )}
      {isForeign(currency, book) && values.costKind === "EXPLICIT" && (
        <AmountPicker form={form} field="cost" label="Cuánto costó" currency={book.functional} description="Por el importe total, no por unidad." />
      )}
    </>
  );
}
