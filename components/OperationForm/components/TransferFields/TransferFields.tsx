import type { OperationFieldsProps } from "../../types";
import { currencyOf, destinations, mainAccounts } from "../../utils";
import { AccountPicker } from "../AccountPicker";
import { AmountPicker } from "../AmountPicker";
import { FeeFields } from "../FeeFields";

export function TransferFields({ form, book }: OperationFieldsProps) {
  const { accountId } = form.values;
  return (
    <>
      <AccountPicker form={form} book={book} field="accountId" label="From" offered={mainAccounts("TRANSFER", book)} />
      <AccountPicker form={form} book={book} field="toAccountId" label="To" offered={destinations("TRANSFER", accountId, book)} />
      <AmountPicker form={form} field="amount" label="Amount" currency={currencyOf(accountId, book)} />
      <FeeFields form={form} book={book} />
    </>
  );
}
