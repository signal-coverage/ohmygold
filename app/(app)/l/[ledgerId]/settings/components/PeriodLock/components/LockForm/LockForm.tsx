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
    <Form label="Bloquear un período" submitLabel="Bloquear período" onSubmit={form.submit} isSubmitting={form.isSubmitting} readOnlyReason={readOnlyReason} error={form.formError}>
      <TextField
        label="Bloquear hasta"
        type="date"
        min={lockedThrough === undefined ? undefined : addDays(lockedThrough, 1)}
        max={lastEndedDay}
        value={form.values.date}
        onChange={(date) => form.setField("date", date)}
        description="Ese día y todos los anteriores. No se puede bloquear hoy: todavía no terminó."
        errorMessage={form.errors.date}
        isRequired
      />
    </Form>
  );
}
