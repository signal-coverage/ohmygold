"use client";

import { FieldError, Label, TimeField as HeroTimeField } from "@heroui/react";
import { useMemo } from "react";
import { FIELD } from "./styles";
import type { TimeFieldProps } from "./types";
import { toTime } from "./utils";

export function TimeField({ label, value, onChange, errorMessage, isRequired, isDisabled }: TimeFieldProps) {
  const time = useMemo(() => toTime(value), [value]);
  return (
    <HeroTimeField
      className={FIELD}
      value={time}
      // The field counts in seconds too; the books' times are to the minute.
      onChange={(next) => onChange(next?.toString().slice(0, 5) ?? "")}
      isRequired={isRequired}
      isDisabled={isDisabled}
      isInvalid={errorMessage !== undefined}
      validationBehavior="aria"
      hourCycle={24}
      shouldForceLeadingZeros
    >
      <Label>{label}</Label>
      <HeroTimeField.Group fullWidth>
        <HeroTimeField.Input>{(segment) => <HeroTimeField.Segment segment={segment} />}</HeroTimeField.Input>
      </HeroTimeField.Group>
      <FieldError>{errorMessage}</FieldError>
    </HeroTimeField>
  );
}
