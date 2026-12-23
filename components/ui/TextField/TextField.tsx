"use client";

import { Description, FieldError, Input, InputGroup, Label, TextField as HeroTextField } from "@heroui/react";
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
  placeholder,
  isRequired,
  isDisabled,
  suffix,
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
      {suffix === undefined ? (
        <Input placeholder={placeholder} inputMode={inputMode} autoComplete="off" />
      ) : (
        <InputGroup fullWidth>
          <InputGroup.Input placeholder={placeholder} inputMode={inputMode} autoComplete="off" />
          <InputGroup.Suffix>{suffix}</InputGroup.Suffix>
        </InputGroup>
      )}
      {description !== undefined && <Description>{description}</Description>}
      <FieldError>{errorMessage}</FieldError>
    </HeroTextField>
  );
}
