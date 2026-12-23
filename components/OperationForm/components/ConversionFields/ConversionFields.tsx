import type { OperationFieldsProps } from "../../types";
import { currencyOf, destinations, mainAccounts, needsExecutedValue } from "../../utils";
import { AccountPicker } from "../AccountPicker";
import { AmountPicker } from "../AmountPicker";
import { FeeFields } from "../FeeFields";
import { OriginalValue } from "../OriginalValue";

export function ConversionFields({ form, book }: OperationFieldsProps) {
  const { accountId, toAccountId } = form.values;
  const isValueNeeded = needsExecutedValue(form.values, book);
  return (
    <>
      <AccountPicker form={form} book={book} field="accountId" label="From" offered={mainAccounts("CONVERSION", book)} />
      <AmountPicker form={form} field="amount" label="You give" currency={currencyOf(accountId, book)} />
      <AccountPicker form={form} book={book} field="toAccountId" label="To" offered={destinations("CONVERSION", accountId, book)} />
      <AmountPicker form={form} field="toAmount" label="You get" currency={currencyOf(toAccountId, book)} />
      {isValueNeeded && (
        <AmountPicker
          form={form}
          field="executed"
          label="What it was worth"
          currency={book.functional}
          description="Optional. Left empty, the exchange rate recorded for that day decides it."
          isOptional
        />
      )}
      {isValueNeeded && book.originalValue !== undefined && <OriginalValue form={form} book={book} value={book.originalValue} />}
      <FeeFields form={form} book={book} />
    </>
  );
}
