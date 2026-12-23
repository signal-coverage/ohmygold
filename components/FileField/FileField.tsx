"use client";

import { useId } from "react";
import { ERROR, FIELD, INPUT, LABEL, NOTE } from "./styles";
import type { FileFieldProps } from "./types";

/** A native file input. It cannot be given a value, so the file in `value` is also named in words. */
export function FileField({ label, value, onChange, accept, description, errorMessage, isRequired }: FileFieldProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const errorId = `${id}-error`;
  return (
    <div className={FIELD}>
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <input
        id={id}
        type="file"
        accept={accept}
        aria-required={isRequired}
        aria-invalid={errorMessage !== undefined || undefined}
        aria-describedby={errorMessage === undefined ? noteId : `${noteId} ${errorId}`}
        onChange={(event) => onChange(event.target.files?.[0] ?? null)}
        className={INPUT}
      />
      <div id={noteId} className={NOTE}>
        {description !== undefined && <p>{description}</p>}
        {value !== null && <p>{`Elegido: ${value.name}`}</p>}
      </div>
      {errorMessage !== undefined && (
        <p id={errorId} className={ERROR}>
          {errorMessage}
        </p>
      )}
    </div>
  );
}
