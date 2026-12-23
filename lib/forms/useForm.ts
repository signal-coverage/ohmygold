"use client";

import { useRef, useState } from "react";
import type { ZodType } from "zod";
import { submitErrorMessage } from "./errors";
import { useIdempotencyKey } from "./idempotency";

export interface UseFormOptions<Values extends object, Output> {
  /** Checks the values and produces what `onSubmit` receives. */
  schema: ZodType<Output>;
  initial: Values;
  /** Reject to keep the form open with the reason. The key stays the same until a submit succeeds. */
  onSubmit: (output: Output, context: { idempotencyKey: string }) => Promise<unknown> | unknown;
}

export interface FormState<Values extends object> {
  values: Values;
  /** The first problem of each field. */
  errors: Partial<Record<keyof Values, string>>;
  setField: <Field extends keyof Values>(field: Field, value: Values[Field]) => void;
  submit: () => Promise<void>;
  isSubmitting: boolean;
  /** A problem that belongs to no single field, or the server's rejection. */
  formError: string | undefined;
}

export function useForm<Values extends object, Output = Values>({ schema, initial, onSubmit }: UseFormOptions<Values, Output>): FormState<Values> {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<FormState<Values>["errors"]>({});
  const [formError, setFormError] = useState<string>();
  const [isSubmitting, setSubmitting] = useState(false);
  // State only changes on the next render; a double click arrives before it.
  const inFlight = useRef(false);
  const { key, reset } = useIdempotencyKey();

  function setField<Field extends keyof Values>(field: Field, value: Values[Field]) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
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
      setFormError(general);
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    setErrors({});
    setFormError(undefined);
    try {
      await onSubmit(parsed.data, { idempotencyKey: key });
      reset();
    } catch (error) {
      setFormError(submitErrorMessage(error));
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  return { values, errors, setField, submit, isSubmitting, formError };
}
