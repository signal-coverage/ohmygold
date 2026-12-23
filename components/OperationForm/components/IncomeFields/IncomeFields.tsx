import { categoriesOf } from "@/lib/accounts/options";
import type { OperationFieldsProps } from "../../types";
import { currencyOf, mainAccounts } from "../../utils";
import { AccountPicker } from "../AccountPicker";
import { AmountPicker } from "../AmountPicker";

export function IncomeFields({ form, book }: OperationFieldsProps) {
  return (
    <>
      <AccountPicker form={form} book={book} field="accountId" label="Received in" offered={mainAccounts("INCOME", book)} />
      <AccountPicker form={form} book={book} field="categoryId" label="Category" offered={categoriesOf(book.accounts, "INCOME")} />
      <AmountPicker form={form} field="amount" label="Amount" currency={currencyOf(form.values.accountId, book)} />
    </>
  );
}
