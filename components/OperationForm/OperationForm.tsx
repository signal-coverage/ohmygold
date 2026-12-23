"use client";

import { DateTimeField } from "@/components/DateTimeField";
import { Form } from "@/components/Form";
import { TextField } from "@/components/ui/TextField";
import { MissingRate } from "./components/MissingRate";
import { RateOverrideField } from "./components/RateOverrideField";
import { SavedBefore } from "./components/SavedBefore";
import { FIELDS } from "./fields";
import { useOperationForm } from "./hooks";
import type { OperationFormProps } from "./types";

/** Records one operation, or replaces one when given an `original`. Give it a `key` per type: each starts afresh. */
export function OperationForm({ type, accounts, original, submitLabel, onSubmit, header, validateHeader, actions }: OperationFormProps) {
  const { form, book, readOnlyReason, journalPath, missingRate, overriddenBase } = useOperationForm({ type, accounts, original, onSubmit });
  const { values, errors, setField } = form;
  const Fields = FIELDS[type];

  function submit() {
    if (validateHeader === undefined || validateHeader()) void form.submit();
  }

  function errorContent() {
    if (missingRate !== undefined) return <MissingRate form={form} book={book} rate={missingRate} />;
    if (form.errorCode === "IDEMPOTENCY_CONFLICT") return <SavedBefore form={form} journalPath={journalPath} canRepeat={original === undefined} />;
    return form.formError;
  }

  return (
    <Form label="Operation" submitLabel={submitLabel} onSubmit={submit} isSubmitting={form.isSubmitting} readOnlyReason={readOnlyReason} error={errorContent()} actions={actions}>
      {header}
      <Fields form={form} book={book} />
      <DateTimeField label="When" value={values.at} onChange={(at) => setField("at", at)} timezone={book.timezone} errorMessage={errors.at} isRequired />
      <TextField label="Description" value={values.description} onChange={(text) => setField("description", text)} errorMessage={errors.description} isRequired />
      {overriddenBase !== undefined && <RateOverrideField form={form} book={book} base={overriddenBase} />}
    </Form>
  );
}
