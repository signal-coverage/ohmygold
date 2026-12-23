"use client";

import { Description, FieldError, Label, ListBox, Select as HeroSelect } from "@heroui/react";
import { DEFAULT_PLACEHOLDER } from "./consts";
import { HIDDEN_LABEL } from "./styles";
import type { SelectProps } from "./types";

export function Select({
  label,
  isLabelHidden = false,
  options,
  value,
  onChange,
  description,
  errorMessage,
  placeholder = DEFAULT_PLACEHOLDER,
  name,
  isRequired,
  isDisabled,
}: SelectProps) {
  return (
    <HeroSelect
      fullWidth
      name={name}
      placeholder={placeholder}
      value={value}
      onChange={(next) => next !== null && onChange(String(next))}
      isRequired={isRequired}
      isDisabled={isDisabled}
      isInvalid={errorMessage !== undefined}
      validationBehavior="aria"
    >
      <Label className={isLabelHidden ? HIDDEN_LABEL : undefined}>{label}</Label>
      <HeroSelect.Trigger>
        <HeroSelect.Value />
        <HeroSelect.Indicator />
      </HeroSelect.Trigger>
      {description !== undefined && <Description>{description}</Description>}
      <FieldError>{errorMessage}</FieldError>
      <HeroSelect.Popover>
        <ListBox>
          {options.map((option) => (
            <ListBox.Item key={option.value} id={option.value} textValue={option.label}>
              {option.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </HeroSelect.Popover>
    </HeroSelect>
  );
}
