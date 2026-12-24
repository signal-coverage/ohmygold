"use client";

import { FieldError, Label, TimeField as HeroTimeField } from "@heroui/react";
import { useMemo, useRef } from "react";
import { isPartlyEmpty } from "@/lib/ui/dateSegments";
import { FIELD } from "./styles";
import type { TimeFieldProps } from "./types";
import { toTime } from "./utils";

export function TimeField({ label, value, onChange, errorMessage, isRequired, isDisabled }: TimeFieldProps) {
  const time = useMemo(() => toTime(value), [value]);
  const root = useRef<HTMLDivElement>(null);
  return (
    <HeroTimeField
      ref={root}
      className={FIELD}
      value={time}
      // The field counts in seconds too; the books' times are to the minute.
      onChange={(next) => onChange(next?.toString().slice(0, 5) ?? "")}
      onBlur={() => {
        if (value !== "" && isPartlyEmpty(root.current)) onChange("");
      }}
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
