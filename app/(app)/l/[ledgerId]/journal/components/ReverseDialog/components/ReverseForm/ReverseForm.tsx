"use client";

import { DateTimeField } from "@/components/DateTimeField";
import { Form } from "@/components/Form";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { TextField } from "@/components/ui/TextField";
import { useReverseForm } from "./hooks";
import type { ReverseFormProps } from "./types";

export function ReverseForm({ item, onDone }: ReverseFormProps) {
  const { form, canChooseDate, isLocked, readOnlyReason } = useReverseForm({ item, onDone });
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
      belowZero={form.belowZero}
      actions={
        <Button variant="ghost" onPress={onDone}>
          Cancelar
        </Button>
      }
    >
      <p>
        {values.isDateChosen
          ? "Registra exactamente lo contrario de la operación, con la fecha que elija. Las dos quedan en Movimientos."
          : isLocked
            ? "Registra exactamente lo contrario de la operación, con fecha de hoy porque la suya está bloqueada. Las dos quedan en Movimientos."
            : "Registra exactamente lo contrario de la operación, con la misma fecha que ella. Las dos quedan en Movimientos."}
      </p>
      <TextField label="Motivo" value={values.reason} onChange={(reason) => setField("reason", reason)} errorMessage={errors.reason} isRequired />
      {canChooseDate && (
        <Checkbox
          label="Elegir otra fecha"
          description="Los saldos la siguen contando desde su fecha hasta la que elija; en los informes, la anulación se resta en la fecha elegida."
          isSelected={values.isDateChosen}
          onChange={(isDateChosen) => setField("isDateChosen", isDateChosen)}
        />
      )}
      {values.isDateChosen && <DateTimeField label="Fecha de anulación" value={values.at} onChange={(at) => setField("at", at)} errorMessage={errors.at} isRequired />}
    </Form>
  );
}
