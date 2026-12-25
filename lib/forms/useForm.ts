"use client";

import { useRef, useState } from "react";
import type { ZodType } from "zod";
import type { BelowZeroAccount } from "@/server/domain";
import { appCodeOf, belowZeroOf, submitErrorMessage } from "./errors";
import { useIdempotencyKey } from "./idempotency";

export interface UseFormOptions<Values extends object, Output> {
  /** Checks the values and produces what `onSubmit` receives. */
  schema: ZodType<Output>;
  initial: Values;
  /**
   * Reject to keep the form open with the reason. The key stays the same until a submit succeeds. `confirmed` says the
   * person accepted leaving money below zero: a write the server can refuse for that sends it along.
   */
  onSubmit: (output: Output, context: { idempotencyKey: string; confirmed: boolean }) => Promise<unknown> | unknown;
  /** Go back to `initial` once a submit succeeds, for a form whose page stays mounted after it. */
  resetOnSuccess?: boolean;
  /**
   * Temporary, while the screens are wired one at a time: turn it on in a form that gives `belowZero` to `Form` and
   * sends `confirmed` with its request. Without it a refusal below zero is shown like any other. To be removed, and the
   * behaviour kept on, once every form that can get that refusal turns it on.
   */
  canConfirmBelowZero?: boolean;
}

/** A write the server refused because it leaves money below zero, waiting for the person's answer. */
export interface BelowZeroPrompt {
  accounts: BelowZeroAccount[];
  /** Sends the same request again, marked as confirmed. */
  confirm: () => Promise<void>;
  cancel: () => void;
}

export interface FormState<Values extends object> {
  values: Values;
  /** The first problem of each field. */
  errors: Partial<Record<keyof Values, string>>;
  setField: <Field extends keyof Values>(field: Field, value: Values[Field]) => void;
  /** Sets every value at once, to fill or empty the form, and forgets its errors. */
  replaceValues: (next: Values) => void;
  submit: () => Promise<void>;
  isSubmitting: boolean;
  /** A problem that belongs to no single field, or the server's rejection. */
  formError: string | undefined;
  /** The application's code of the server's rejection, for a form that can offer a way out of it. */
  errorCode: string | undefined;
  /** Set instead of `formError` when the server asks before going below zero; give it to `Form`. */
  belowZero?: BelowZeroPrompt;
  /** Forgets the last rejection. */
  clearError: () => void;
  /** Makes the next submit a new write instead of a retry of the last one. Only on the person's word: it can duplicate. */
  renewKey: () => void;
}

export function useForm<Values extends object, Output = Values>({
  schema,
  initial,
  onSubmit,
  resetOnSuccess = false,
  canConfirmBelowZero = false,
}: UseFormOptions<Values, Output>): FormState<Values> {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<FormState<Values>["errors"]>({});
  const [formError, setFormError] = useState<string>();
  const [errorCode, setErrorCode] = useState<string>();
  const [refused, setRefused] = useState<{ output: Output; accounts: BelowZeroAccount[] }>();
  const [isSubmitting, setSubmitting] = useState(false);
  // State only changes on the next render; a double click arrives before it.
  const inFlight = useRef(false);
  const { key, reset } = useIdempotencyKey();

  function setField<Field extends keyof Values>(field: Field, value: Values[Field]) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  function clearError() {
    setFormError(undefined);
    setErrorCode(undefined);
    setRefused(undefined);
  }

  function replaceValues(next: Values) {
    setValues(next);
    setErrors({});
    clearError();
  }

  async function submit() {
    if (inFlight.current) return;
    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      const fieldErrors: FormState<Values>["errors"] = {};
      let general: string | undefined;
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field !== undefined && field in values) fieldErrors[field as keyof Values] ??= issue.message;
        else general ??= issue.message;
      }
      setErrors(fieldErrors);
      clearError();
      setFormError(general);
      return;
    }
    await send(parsed.data, false);
  }

  async function send(output: Output, confirmed: boolean) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setErrors({});
    clearError();
    try {
      await onSubmit(output, { idempotencyKey: key, confirmed });
      reset();
      if (resetOnSuccess) setValues(initial);
    } catch (error) {
      const accounts = canConfirmBelowZero ? belowZeroOf(error) : undefined;
      if (accounts === undefined) setFormError(submitErrorMessage(error));
      else setRefused({ output, accounts });
      setErrorCode(appCodeOf(error));
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  const belowZero: BelowZeroPrompt | undefined = refused && { accounts: refused.accounts, confirm: () => send(refused.output, true), cancel: clearError };

  return { values, errors, setField, replaceValues, submit, isSubmitting, formError, errorCode, belowZero, clearError, renewKey: reset };
}
