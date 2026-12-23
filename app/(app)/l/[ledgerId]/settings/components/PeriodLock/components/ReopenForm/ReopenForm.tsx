"use client";

import { Form } from "@/components/Form";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { addDays } from "@/lib/format";
import { useReopenForm } from "./hooks";
import type { ReopenFormProps } from "./types";

export function ReopenForm(props: ReopenFormProps) {
  const { lockedThrough, onDone } = props;
  const { form, disabledReason } = useReopenForm(props);
  const { values, errors, setField } = form;
  return (
    <Form
      label="Reopen a period"
      submitLabel="Reopen"
      submitVariant="danger"
      onSubmit={form.submit}
      isSubmitting={form.isSubmitting}
      readOnlyReason={disabledReason}
      error={form.formError}
      actions={
        <Button variant="ghost" onPress={onDone}>
          Cancel
        </Button>
      }
    >
      <p>Days after the one you choose can be changed again, so reports already used may no longer match.</p>
      <TextField
        label="Keep locked through"
        type="date"
        max={addDays(lockedThrough, -1)}
        value={values.date}
        onChange={(date) => setField("date", date)}
        errorMessage={errors.date}
        isRequired
      />
      <TextField
        label="Reason"
        value={values.reason}
        onChange={(reason) => setField("reason", reason)}
        description="It stays in the audit trail with your name."
        errorMessage={errors.reason}
        isRequired
      />
    </Form>
  );
}
