"use client";

import { Calendar, DateField, DatePicker as HeroDatePicker, Description, FieldError, Label } from "@heroui/react";
import { useMemo } from "react";
import { PICKER } from "./styles";
import type { DatePickerProps } from "./types";
import { toCalendarDate } from "./utils";

export function DatePicker({ label, value, onChange, description, errorMessage, min, max, isRequired, isDisabled }: DatePickerProps) {
  const date = useMemo(() => toCalendarDate(value), [value]);
  const first = useMemo(() => toCalendarDate(min ?? ""), [min]);
  const last = useMemo(() => toCalendarDate(max ?? ""), [max]);
  return (
    <HeroDatePicker
      className={PICKER}
      value={date}
      onChange={(next) => onChange(next?.toString() ?? "")}
      isRequired={isRequired}
      isDisabled={isDisabled}
      isInvalid={errorMessage !== undefined}
      validationBehavior="aria"
      // 05/01/2026 and not 5/1/2026.
      shouldForceLeadingZeros
    >
      <Label>{label}</Label>
      <DateField.Group fullWidth>
        <DateField.Input>{(segment) => <DateField.Segment segment={segment} />}</DateField.Input>
        <DateField.Suffix>
          <HeroDatePicker.Trigger>
            <HeroDatePicker.TriggerIndicator />
          </HeroDatePicker.Trigger>
        </DateField.Suffix>
      </DateField.Group>
      {description !== undefined && <Description>{description}</Description>}
      <FieldError>{errorMessage}</FieldError>
      <HeroDatePicker.Popover>
        {/* The range is the calendar's alone: on the field it would complain of years still being typed. */}
        <Calendar aria-label={label} minValue={first ?? undefined} maxValue={last ?? undefined}>
          <Calendar.Header>
            <Calendar.YearPickerTrigger>
              <Calendar.YearPickerTriggerHeading />
              <Calendar.YearPickerTriggerIndicator />
            </Calendar.YearPickerTrigger>
            <Calendar.NavButton slot="previous" />
            <Calendar.NavButton slot="next" />
          </Calendar.Header>
          <Calendar.Grid>
            <Calendar.GridHeader>{(day) => <Calendar.HeaderCell>{day}</Calendar.HeaderCell>}</Calendar.GridHeader>
            <Calendar.GridBody>{(day) => <Calendar.Cell date={day} />}</Calendar.GridBody>
          </Calendar.Grid>
          <Calendar.YearPickerGrid>
            <Calendar.YearPickerGridBody>{({ year }) => <Calendar.YearPickerCell year={year} />}</Calendar.YearPickerGridBody>
          </Calendar.YearPickerGrid>
        </Calendar>
      </HeroDatePicker.Popover>
    </HeroDatePicker>
  );
}
