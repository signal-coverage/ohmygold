"use client";

import { Description, FieldError, Input, Label, TextField as HeroTextField } from "@heroui/react";
import type { TextFieldProps } from "./types";

export function TextField({
  label,
  value,
  onChange,
  onBlur,
  description,
  errorMessage,
  name,
  type = "text",
  inputMode,
  min,
  max,
  placeholder,
  isRequired,
  isDisabled,
}: TextFieldProps) {
  return (
    <HeroTextField
      fullWidth
      name={name}
      type={type}
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      isRequired={isRequired}
      isDisabled={isDisabled}
      isInvalid={errorMessage !== undefined}
      validationBehavior="aria"
    >
      <Label>{label}</Label>
      <Input placeholder={placeholder} inputMode={inputMode} min={min} max={max} autoComplete="off" />
      {description !== undefined && <Description>{description}</Description>}
      <FieldError>{errorMessage}</FieldError>
    </HeroTextField>
  );
}
