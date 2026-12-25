import { useMemo } from "react";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ledgerPath } from "@/lib/ledger/routes";
import type { Book, OperationFormProps } from "./types";
import { emptyValues, onlyCategoryChanged, submissionSchema, unsupportedReason } from "./utils";

type UseOperationFormOptions = Pick<OperationFormProps, "type" | "accounts" | "categories" | "original" | "onSubmit" | "onRelabel">;

export function useOperationForm({ type, accounts, categories, original, onSubmit, onRelabel }: UseOperationFormOptions) {
  const { ledgerId, currencies, readOnlyReason } = useCurrentLedger();
  const originalAt = original?.effectiveAt;
  const book = useMemo<Book>(
    () => ({ accounts, categories, currencies, ...(originalAt !== undefined && { originalAt }) }),
    [accounts, categories, currencies, originalAt],
  );
  const relabelFrom = onRelabel === undefined ? undefined : original?.values;
  const form = useForm({
    schema: submissionSchema(type, book, relabelFrom),
    initial: { ...emptyValues(), ...original?.values },
    resetOnSuccess: true,
    canConfirmBelowZero: true,
    onSubmit: (submission, { idempotencyKey, confirmed }) => {
      if ("relabelTo" in submission) return onRelabel!(submission.relabelTo);
      const { command, categoryId } = submission;
      return onSubmit({ ...command, idempotencyKey }, { ...(categoryId !== undefined && { categoryId }), confirmed });
    },
  });

  return {
    form,
    book,
    readOnlyReason,
    unsupported: unsupportedReason(type, book),
    isRelabel: relabelFrom !== undefined && onlyCategoryChanged(form.values, relabelFrom),
    journalPath: ledgerPath(ledgerId, "/journal"),
  };
}
