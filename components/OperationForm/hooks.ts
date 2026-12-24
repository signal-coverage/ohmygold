import { useMemo } from "react";
import { useForm, type FormState } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { addRatePath, ledgerPath } from "@/lib/ledger/routes";
import { RATE_CODES } from "./consts";
import type { Book, OperationFormProps, OperationValues } from "./types";
import { commandSchema, emptyValues, onlyCategoryChanged, rateNeeded, unsupportedReason } from "./utils";

export function useOperationForm({ type, accounts, categories, original, onSubmit }: Pick<OperationFormProps, "type" | "accounts" | "categories" | "original" | "onSubmit">) {
  const { ledgerId, ledger, currencies, readOnlyReason } = useCurrentLedger();
  const originalAt = original?.effectiveAt;
  const originalValue = original?.bookedValue;
  const book = useMemo<Book>(
    () => ({
      accounts,
      categories,
      currencies,
      functional: currencies.find((c) => c.code === ledger.functionalCurrency)!,
      ...(originalAt !== undefined && { originalAt }),
      ...(originalValue !== undefined && { originalValue }),
    }),
    [accounts, categories, currencies, ledger.functionalCurrency, originalAt, originalValue],
  );
  // Annotated: `onSubmit` reads the values it is submitting.
  const form: FormState<OperationValues> = useForm({
    schema: commandSchema(type, book),
    initial: { ...emptyValues(), ...original?.values },
    resetOnSuccess: true,
    onSubmit: ({ command, categoryId }, { idempotencyKey }) =>
      onSubmit(
        { ...command, idempotencyKey },
        { ...(categoryId !== undefined && { categoryId }), onlyCategory: original !== undefined && onlyCategoryChanged(form.values, original.values) },
      ),
  });

  const base = rateNeeded(type, form.values, book);
  const isOverridden = base !== undefined && form.values.overrideBase === base;
  const isRateRejected = RATE_CODES.has(form.errorCode ?? "") && base !== undefined;
  return {
    form,
    book,
    readOnlyReason,
    unsupported: unsupportedReason(type, book),
    journalPath: ledgerPath(ledgerId, "/journal"),
    /** The pair of the rate this operation needs and does not have. */
    missingRate: isRateRejected && !isOverridden ? { base, addPath: (at?: string) => addRatePath(ledgerId, { base, quote: book.functional.code, ...(at !== undefined && { at }) }) } : undefined,
    overriddenBase: isOverridden ? base : undefined,
  };
}
