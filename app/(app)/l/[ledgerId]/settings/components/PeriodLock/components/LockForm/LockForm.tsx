"use client";

import { Form } from "@/components/Form";
import { TextField } from "@/components/ui/TextField";
import { addDays } from "@/lib/format";
import { useLockForm } from "./hooks";
import type { LockFormProps } from "./types";

export function LockForm(props: LockFormProps) {
  const { lockedThrough, lastEndedDay } = props;
  const { form, readOnlyReason } = useLockForm(props);
  return (
    <Form label="Lock a period" submitLabel="Lock period" onSubmit={form.submit} isSubmitting={form.isSubmitting} readOnlyReason={readOnlyReason} error={form.formError}>
      <TextField
        label="Lock through"
        type="date"
        min={lockedThrough === undefined ? undefined : addDays(lockedThrough, 1)}
        max={lastEndedDay}
        value={form.values.date}
        onChange={(date) => form.setField("date", date)}
        description="That day and every one before it. Today cannot be locked: it has not ended."
        errorMessage={form.errors.date}
        isRequired
      />
    </Form>
  );
}
