import type { OperationFieldsProps } from "../../types";
import { currencyOf, mainAccounts } from "../../utils";
import { AccountPicker } from "../AccountPicker";
import { AmountPicker } from "../AmountPicker";
import { CategoryField } from "../CategoryField";

export function ExpenseFields({ form, book }: OperationFieldsProps) {
  return (
    <>
      <AccountPicker form={form} book={book} field="accountId" label="Pagado desde" offered={mainAccounts("EXPENSE", book)} />
      <CategoryField form={form} book={book} type="EXPENSE" />
      <AmountPicker form={form} field="amount" label="Importe" currency={currencyOf(form.values.accountId, book)} />
    </>
  );
}
