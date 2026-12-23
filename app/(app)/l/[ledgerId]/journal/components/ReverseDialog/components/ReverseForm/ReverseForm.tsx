"use client";

import { DateTimeField } from "@/components/DateTimeField";
import { Form } from "@/components/Form";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { TextField } from "@/components/ui/TextField";
import { useReverseForm } from "./hooks";
import type { ReverseFormProps } from "./types";

export function ReverseForm({ item, onDone }: ReverseFormProps) {
  const { form, timezone, canBeEarlier, isFuture, readOnlyReason } = useReverseForm({ item, onDone });
  const { values, errors, setField } = form;
  return (
    <Form
      label="Reverse operation"
      submitLabel="Reverse operation"
      submitVariant="danger"
      onSubmit={form.submit}
      isSubmitting={form.isSubmitting}
      readOnlyReason={readOnlyReason}
      error={form.formError}
      actions={
        <Button variant="ghost" onPress={onDone}>
          Cancel
        </Button>
      }
    >
      <p>
        {isFuture
          ? "This records the exact opposite of the operation, dated when the operation is. Both stay in the journal."
          : "This records the exact opposite of the operation, dated today. Both stay in the journal."}
      </p>
      <TextField label="Reason" value={values.reason} onChange={(reason) => setField("reason", reason)} errorMessage={errors.reason} isRequired />
      {canBeEarlier && (
        <Checkbox
          label="Date it earlier than today"
          description="Changes the reports of days that have already passed."
          isSelected={values.isEarlier}
          onChange={(isEarlier) => setField("isEarlier", isEarlier)}
        />
      )}
      {values.isEarlier && <DateTimeField label="Reversal date" value={values.at} onChange={(at) => setField("at", at)} timezone={timezone} errorMessage={errors.at} isRequired />}
    </Form>
  );
}
