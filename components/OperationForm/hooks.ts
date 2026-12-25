import { useMemo } from "react";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { addRatePath, ledgerPath } from "@/lib/ledger/routes";
import { RATE_CODES } from "./consts";
import type { Book, OperationFormProps } from "./types";
import { emptyValues, onlyCategoryChanged, rateNeeded, submissionSchema, unsupportedReason } from "./utils";

type UseOperationFormOptions = Pick<OperationFormProps, "type" | "accounts" | "categories" | "original" | "onSubmit" | "onRelabel">;

export function useOperationForm({ type, accounts, categories, original, onSubmit, onRelabel }: UseOperationFormOptions) {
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
  const relabelFrom = onRelabel === undefined ? undefined : original?.values;
  const form = useForm({
    schema: submissionSchema(type, book, relabelFrom),
    initial: { ...emptyValues(), ...original?.values },
    resetOnSuccess: true,
    onSubmit: (submission, { idempotencyKey }) => {
      if ("relabelTo" in submission) return onRelabel!(submission.relabelTo);
      const { command, categoryId } = submission;
      return onSubmit({ ...command, idempotencyKey }, { ...(categoryId !== undefined && { categoryId }) });
    },
  });

  const base = rateNeeded(type, form.values, book);
  const isOverridden = base !== undefined && form.values.overrideBase === base;
  const isRateRejected = RATE_CODES.has(form.errorCode ?? "") && base !== undefined;
  return {
    form,
    book,
    readOnlyReason,
    unsupported: unsupportedReason(type, book),
    isRelabel: relabelFrom !== undefined && onlyCategoryChanged(form.values, relabelFrom),
    journalPath: ledgerPath(ledgerId, "/journal"),
    /** The pair of the rate this operation needs and does not have. */
    missingRate: isRateRejected && !isOverridden ? { base, addPath: (at?: string) => addRatePath(ledgerId, { base, quote: book.functional.code, ...(at !== undefined && { at }) }) } : undefined,
    overriddenBase: isOverridden ? base : undefined,
  };
}
