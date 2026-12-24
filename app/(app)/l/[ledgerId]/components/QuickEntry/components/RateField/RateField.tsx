"use client";

import { TextField } from "@/components/ui/TextField";
import { useQuickEntry } from "../../hooks";
import type { RateFieldProps } from "./types";

export function RateField({ foreign, value, onChange, errorMessage, note }: RateFieldProps) {
  const { book } = useQuickEntry();
  const meaning = `Cuántos ${book.functional} vale 1 ${foreign}.`;
  return (
    <TextField
      label="Valor del cambio"
      inputMode="decimal"
      value={value}
      onChange={onChange}
      description={note === undefined ? meaning : `${note} ${meaning}`}
      errorMessage={errorMessage}
      isRequired
    />
  );
}
