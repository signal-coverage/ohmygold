import type { OperationFieldsProps } from "../../types";
import { currencyOf, mainAccounts } from "../../utils";
import { AccountPicker } from "../AccountPicker";
import { AmountPicker } from "../AmountPicker";
import { CategoryField } from "../CategoryField";

export function IncomeFields({ form, book }: OperationFieldsProps) {
  return (
    <>
      <AccountPicker form={form} book={book} field="accountId" label="Recibido en" offered={mainAccounts("INCOME", book)} />
      <CategoryField form={form} book={book} type="INCOME" />
      <AmountPicker form={form} field="amount" label="Importe" currency={currencyOf(form.values.accountId, book)} />
    </>
  );
}
