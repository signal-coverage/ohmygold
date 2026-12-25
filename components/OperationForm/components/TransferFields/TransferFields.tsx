import type { OperationFieldsProps } from "../../types";
import { currencyOf, destinations, mainAccounts } from "../../utils";
import { AccountPicker } from "../AccountPicker";
import { AmountPicker } from "../AmountPicker";
import { CategoryField } from "../CategoryField";

export function TransferFields({ form, book }: OperationFieldsProps) {
  const { accountId } = form.values;
  return (
    <>
      <AccountPicker form={form} book={book} field="accountId" label="Desde" offered={mainAccounts("TRANSFER", book)} />
      <AccountPicker form={form} book={book} field="toAccountId" label="Hacia" offered={destinations("TRANSFER", accountId, book)} />
      <CategoryField form={form} book={book} type="TRANSFER" />
      <AmountPicker form={form} field="amount" label="Importe" currency={currencyOf(accountId, book)} />
    </>
  );
}
