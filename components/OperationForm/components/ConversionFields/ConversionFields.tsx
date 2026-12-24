import type { OperationFieldsProps } from "../../types";
import { currencyOf, destinations, mainAccounts, needsExecutedValue } from "../../utils";
import { AccountPicker } from "../AccountPicker";
import { AmountPicker } from "../AmountPicker";
import { CategoryField } from "../CategoryField";
import { OriginalValue } from "../OriginalValue";

export function ConversionFields({ form, book }: OperationFieldsProps) {
  const { accountId, toAccountId } = form.values;
  const isValueNeeded = needsExecutedValue(form.values, book);
  return (
    <>
      <AccountPicker form={form} book={book} field="accountId" label="Desde" offered={mainAccounts("CONVERSION", book)} />
      <AmountPicker form={form} field="amount" label="Usted entrega" currency={currencyOf(accountId, book)} />
      <AccountPicker form={form} book={book} field="toAccountId" label="Hacia" offered={destinations("CONVERSION", accountId, book)} />
      <AmountPicker form={form} field="toAmount" label="Usted recibe" currency={currencyOf(toAccountId, book)} />
      <CategoryField form={form} book={book} type="CONVERSION" />
      {isValueNeeded && (
        <AmountPicker
          form={form}
          field="executed"
          label="Cuánto valía"
          currency={book.functional}
          description="Opcional. Si lo deja vacío, lo define el tipo de cambio registrado para ese día."
          isOptional
        />
      )}
      {isValueNeeded && book.originalValue !== undefined && <OriginalValue form={form} book={book} value={book.originalValue} />}
    </>
  );
}
