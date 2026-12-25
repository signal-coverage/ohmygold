"use client";

import { DateTimeField } from "@/components/DateTimeField";
import { Form } from "@/components/Form";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { TextField } from "@/components/ui/TextField";
import { useReverseForm } from "./hooks";
import type { ReverseFormProps } from "./types";

export function ReverseForm({ item, onDone }: ReverseFormProps) {
  const { form, canBeEarlier, isLocked, readOnlyReason } = useReverseForm({ item, onDone });
  const { values, errors, setField } = form;
  return (
    <Form
      label="Anular operación"
      submitLabel="Anular operación"
      submitVariant="danger"
      onSubmit={form.submit}
      isSubmitting={form.isSubmitting}
      readOnlyReason={readOnlyReason}
      error={form.formError}
      actions={
        <Button variant="ghost" onPress={onDone}>
          Cancelar
        </Button>
      }
    >
      <p>
        {isLocked
          ? "Registra exactamente lo contrario de la operación, con fecha de hoy porque la suya está bloqueada. Las dos quedan en Movimientos."
          : "Registra exactamente lo contrario de la operación, con la misma fecha que ella. Las dos quedan en Movimientos."}
      </p>
      <TextField label="Motivo" value={values.reason} onChange={(reason) => setField("reason", reason)} errorMessage={errors.reason} isRequired />
      {canBeEarlier && (
        <Checkbox
          label="Elegir otra fecha"
          description="Cambia los informes de días que ya pasaron."
          isSelected={values.isEarlier}
          onChange={(isEarlier) => setField("isEarlier", isEarlier)}
        />
      )}
      {values.isEarlier && <DateTimeField label="Fecha de anulación" value={values.at} onChange={(at) => setField("at", at)} errorMessage={errors.at} isRequired />}
    </Form>
  );
}
