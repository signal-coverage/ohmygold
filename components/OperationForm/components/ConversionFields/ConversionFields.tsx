import type { OperationFieldsProps } from "../../types";
import { currencyOf, destinations, mainAccounts, rateLine } from "../../utils";
import { AccountPicker } from "../AccountPicker";
import { AmountPicker } from "../AmountPicker";
import { CategoryField } from "../CategoryField";
import { RATE } from "./styles";

export function ConversionFields({ form, book }: OperationFieldsProps) {
  const { accountId, toAccountId } = form.values;
  const rate = rateLine(form.values, book);
  return (
    <>
      <AccountPicker form={form} book={book} field="accountId" label="Desde" offered={mainAccounts("CONVERSION", book)} />
      <AmountPicker form={form} field="amount" label="Usted entrega" currency={currencyOf(accountId, book)} />
      <AccountPicker form={form} book={book} field="toAccountId" label="Hacia" offered={destinations("CONVERSION", accountId, book)} />
      <AmountPicker form={form} field="toAmount" label="Usted recibe" currency={currencyOf(toAccountId, book)} />
      {rate !== undefined && <p className={RATE}>{rate}</p>}
      <CategoryField form={form} book={book} type="CONVERSION" />
    </>
  );
}
