"use client";

import { DatePicker } from "@/components/ui/DatePicker";
import { TimeField } from "@/components/ui/TimeField";
import { FIELDSET, INPUTS, LEGEND } from "./styles";
import type { DateTimeFieldProps } from "./types";

export function DateTimeField({ label, value, onChange, errorMessage, isRequired, isDisabled }: DateTimeFieldProps) {
  return (
    <fieldset className={FIELDSET}>
      <legend className={LEGEND}>{label}</legend>
      <div className={INPUTS}>
        <DatePicker label="Fecha" value={value.date} onChange={(date) => onChange({ ...value, date })} errorMessage={errorMessage} isRequired={isRequired} isDisabled={isDisabled} />
        <TimeField label="Hora" value={value.time} onChange={(time) => onChange({ ...value, time })} isRequired={isRequired} isDisabled={isDisabled} />
      </div>
    </fieldset>
  );
}
