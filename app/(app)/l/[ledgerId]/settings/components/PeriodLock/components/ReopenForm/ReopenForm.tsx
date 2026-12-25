"use client";

import { Form } from "@/components/Form";
import { Button } from "@/components/ui/Button";
import { DatePicker } from "@/components/ui/DatePicker";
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
      label="Reabrir un período"
      submitLabel="Reabrir"
      submitVariant="danger"
      onSubmit={form.submit}
      isSubmitting={form.isSubmitting}
      readOnlyReason={disabledReason}
      error={form.formError}
      actions={
        <Button variant="ghost" onPress={onDone}>
          Cancelar
        </Button>
      }
    >
      <p>Los días posteriores al que elija se podrán modificar otra vez, así que los informes ya usados pueden dejar de coincidir.</p>
      <DatePicker
        label="Mantener bloqueado hasta"
        max={addDays(lockedThrough, -1)}
        value={values.date}
        onChange={(date) => setField("date", date)}
        errorMessage={errors.date}
        isRequired
      />
      <TextField
        label="Motivo"
        value={values.reason}
        onChange={(reason) => setField("reason", reason)}
        description="Queda en el registro de auditoría con su nombre."
        errorMessage={errors.reason}
        isRequired
      />
    </Form>
  );
}
