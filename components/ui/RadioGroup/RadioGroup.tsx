"use client";

import { FieldError, Label, Radio, RadioGroup as HeroRadioGroup } from "@heroui/react";
import { GROUP, LIST, OPTION } from "./styles";
import type { RadioGroupProps } from "./types";

/** One choice among a few, drawn by its content alone: no dot, so the caller marks the chosen one. */
export function RadioGroup({ label, options, value, onChange, errorMessage, optionsClassName, optionClassName }: RadioGroupProps) {
  return (
    <HeroRadioGroup className={GROUP} value={value} onChange={onChange} isInvalid={errorMessage !== undefined} validationBehavior="aria">
      <Label>{label}</Label>
      <div className={optionsClassName ?? LIST}>
        {options.map((option) => (
          <Radio key={option.value} value={option.value} className={OPTION}>
            <Radio.Content className={optionClassName}>{option.content}</Radio.Content>
          </Radio>
        ))}
      </div>
      <FieldError>{errorMessage}</FieldError>
    </HeroRadioGroup>
  );
}
