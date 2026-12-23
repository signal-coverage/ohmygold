import { useMemo } from "react";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { addRatePath, ledgerPath } from "@/lib/ledger/routes";
import { RATE_CODES } from "./consts";
import type { Book, OperationFormProps } from "./types";
import { commandSchema, emptyValues, rateNeeded } from "./utils";

export function useOperationForm({ type, accounts, original, onSubmit }: Pick<OperationFormProps, "type" | "accounts" | "original" | "onSubmit">) {
  const { ledgerId, ledger, currencies, readOnlyReason } = useCurrentLedger();
  const originalAt = original?.effectiveAt;
  const originalValue = original?.bookedValue;
  const book = useMemo<Book>(
    () => ({
      accounts,
      currencies,
      functional: currencies.find((c) => c.code === ledger.functionalCurrency)!,
      timezone: ledger.timezone,
      ...(originalAt !== undefined && { originalAt }),
      ...(originalValue !== undefined && { originalValue }),
    }),
    [accounts, currencies, ledger.functionalCurrency, ledger.timezone, originalAt, originalValue],
  );
  const form = useForm({
    schema: commandSchema(type, book),
    initial: { ...emptyValues(book), ...original?.values },
    resetOnSuccess: true,
    onSubmit: (body, { idempotencyKey }) => onSubmit({ ...body, idempotencyKey }),
  });

  const base = rateNeeded(type, form.values, book);
  const isOverridden = base !== undefined && form.values.overrideBase === base;
  const isRateRejected = RATE_CODES.has(form.errorCode ?? "") && base !== undefined;
  return {
    form,
    book,
    readOnlyReason,
    journalPath: ledgerPath(ledgerId, "/journal"),
    /** The pair of the rate this operation needs and does not have. */
    missingRate: isRateRejected && !isOverridden ? { base, addPath: (at?: string) => addRatePath(ledgerId, { base, quote: book.functional.code, ...(at !== undefined && { at }) }) } : undefined,
    overriddenBase: isOverridden ? base : undefined,
  };
}
