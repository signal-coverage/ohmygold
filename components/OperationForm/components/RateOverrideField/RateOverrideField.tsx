"use client";

import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { GROUP, LEGEND } from "./styles";
import type { RateOverrideFieldProps } from "./types";

/** R5: a rate for this operation alone, which the books keep together with its reason. */
export function RateOverrideField({ form, book, base, isRelabel }: RateOverrideFieldProps) {
  const { values, errors, setField } = form;
  return (
    <fieldset className={GROUP}>
      <legend className={LEGEND}>Tipo de cambio solo para esta operación</legend>
      <TextField
        label={`Cotización (${book.functional.code} por 1 ${base})`}
        inputMode="decimal"
        value={values.overrideRate}
        onChange={(rate) => setField("overrideRate", rate)}
        errorMessage={errors.overrideRate}
        isRequired
      />
      {!isRelabel && (
        <TextField
          label="Motivo de este tipo de cambio"
          value={values.overrideReason}
          onChange={(reason) => setField("overrideReason", reason)}
          errorMessage={errors.overrideReason}
          isRequired
        />
      )}
      <Button variant="ghost" size="sm" onPress={() => setField("overrideBase", null)}>
        Usar el tipo de cambio registrado
      </Button>
    </fieldset>
  );
}
