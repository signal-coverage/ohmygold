"use client";

import { TextField } from "@/components/ui/TextField";
import { FIELDSET, INPUTS, LEGEND } from "./styles";
import type { DateTimeFieldProps } from "./types";

export function DateTimeField({ label, value, onChange, errorMessage, isRequired, isDisabled }: DateTimeFieldProps) {
  return (
    <fieldset className={FIELDSET}>
      <legend className={LEGEND}>{label}</legend>
      <div className={INPUTS}>
        <TextField
          label="Fecha"
          type="date"
          value={value.date}
          onChange={(date) => onChange({ ...value, date })}
          errorMessage={errorMessage}
          isRequired={isRequired}
          isDisabled={isDisabled}
        />
        <TextField label="Hora" type="time" value={value.time} onChange={(time) => onChange({ ...value, time })} isRequired={isRequired} isDisabled={isDisabled} />
      </div>
    </fieldset>
  );
}
