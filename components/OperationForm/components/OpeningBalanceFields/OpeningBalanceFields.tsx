import type { OperationFieldsProps } from "../../types";
import { currencyOf, mainAccounts } from "../../utils";
import { AccountPicker } from "../AccountPicker";
import { AmountPicker } from "../AmountPicker";

export function OpeningBalanceFields({ form, book }: OperationFieldsProps) {
  return (
    <>
      <AccountPicker form={form} book={book} field="accountId" label="Cuenta" offered={mainAccounts("OPENING_BALANCE", book)} />
      <AmountPicker form={form} field="amount" label="Importe" currency={currencyOf(form.values.accountId, book)} description="En una deuda, el importe que usted debe." />
    </>
  );
}
