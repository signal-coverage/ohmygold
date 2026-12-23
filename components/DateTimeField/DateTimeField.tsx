"use client";

import { useId } from "react";
import { TextField } from "@/components/ui/TextField";
import { FIELDSET, INPUTS, LEGEND, NOTE } from "./styles";
import type { DateTimeFieldProps } from "./types";

export function DateTimeField({ label, value, onChange, timezone, errorMessage, isRequired, isDisabled }: DateTimeFieldProps) {
  const noteId = useId();
  return (
    <fieldset aria-describedby={noteId} className={FIELDSET}>
      <legend className={LEGEND}>{label}</legend>
      <div className={INPUTS}>
        <TextField
          label="Date"
          type="date"
          value={value.date}
          onChange={(date) => onChange({ ...value, date })}
          errorMessage={errorMessage}
          isRequired={isRequired}
          isDisabled={isDisabled}
        />
        <TextField label="Time" type="time" value={value.time} onChange={(time) => onChange({ ...value, time })} isRequired={isRequired} isDisabled={isDisabled} />
      </div>
      <p id={noteId} className={NOTE}>
        In the ledger&apos;s timezone, {timezone}.
      </p>
    </fieldset>
  );
}
