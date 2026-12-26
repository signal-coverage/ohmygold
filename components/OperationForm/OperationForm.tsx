"use client";

import { DateTimeField } from "@/components/DateTimeField";
import { Form } from "@/components/Form";
import { Alert } from "@/components/ui/Alert";
import { TextField } from "@/components/ui/TextField";
import { isCategoryType } from "@/server/application/categories/consts";
import { SavedBefore } from "./components/SavedBefore";
import { FIELDS } from "./fields";
import { useOperationForm } from "./hooks";
import type { OperationFormProps } from "./types";

/** Records one operation, or replaces one when given an `original`. Give it a `key` per type: each starts afresh. */
export function OperationForm(props: OperationFormProps) {
  const { type, accounts, categories, original, submitLabel, relabelSubmitLabel = submitLabel, onSubmit, onRelabel, header, validateHeader, actions } = props;
  const { form, book, readOnlyReason, unsupported, isRelabel, journalPath } = useOperationForm({ type, accounts, categories, original, onSubmit, onRelabel });
  const { values, errors, setField } = form;
  const Fields = FIELDS[type];
  const isNoted = isCategoryType(type);

  function submit() {
    if (isRelabel || validateHeader === undefined || validateHeader()) void form.submit();
  }

  function errorContent() {
    if (form.errorCode === "IDEMPOTENCY_CONFLICT") return <SavedBefore form={form} journalPath={journalPath} canRepeat={original === undefined} />;
    return form.formError;
  }

  if (unsupported !== undefined) return <Alert tone="info" title={unsupported} />;

  return (
    <Form label="Operación" submitLabel={isRelabel ? relabelSubmitLabel : submitLabel} onSubmit={submit} isSubmitting={form.isSubmitting} readOnlyReason={readOnlyReason} error={errorContent()} belowZero={form.belowZero} actions={actions}>
      {typeof header === "function" ? header(isRelabel) : header}
      <Fields form={form} book={book} />
      <DateTimeField label="Cuándo" value={values.at} onChange={(at) => setField("at", at)} errorMessage={errors.at} isRequired />
      <TextField
        label={isNoted ? "Nota (opcional)" : "Descripción"}
        value={values.description}
        onChange={(text) => setField("description", text)}
        errorMessage={errors.description}
        isRequired={!isNoted}
      />
    </Form>
  );
}
