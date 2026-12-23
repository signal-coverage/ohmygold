"use client";

import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { GROUP, LEGEND } from "./styles";
import type { RateOverrideFieldProps } from "./types";

/** R5: a rate for this operation alone, which the books keep together with its reason. */
export function RateOverrideField({ form, book, base }: RateOverrideFieldProps) {
  const { values, errors, setField } = form;
  return (
    <fieldset className={GROUP}>
      <legend className={LEGEND}>Rate for this operation only</legend>
      <TextField
        label={`Rate (${book.functional.code} per 1 ${base})`}
        inputMode="decimal"
        value={values.overrideRate}
        onChange={(rate) => setField("overrideRate", rate)}
        errorMessage={errors.overrideRate}
        isRequired
      />
      <TextField
        label="Reason for this rate"
        value={values.overrideReason}
        onChange={(reason) => setField("overrideReason", reason)}
        errorMessage={errors.overrideReason}
        isRequired
      />
      <Button variant="ghost" size="sm" onPress={() => setField("overrideBase", null)}>
        Use the recorded rate instead
      </Button>
    </fieldset>
  );
}
