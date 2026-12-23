"use client";

import { Checkbox as HeroCheckbox, Description } from "@heroui/react";
import type { CheckboxProps } from "./types";

export function Checkbox({ label, isSelected, onChange, description, name, isDisabled }: CheckboxProps) {
  return (
    <HeroCheckbox name={name} isSelected={isSelected} onChange={onChange} isDisabled={isDisabled}>
      <HeroCheckbox.Content>
        <HeroCheckbox.Control>
          <HeroCheckbox.Indicator />
        </HeroCheckbox.Control>
        {label}
      </HeroCheckbox.Content>
      {description !== undefined && <Description>{description}</Description>}
    </HeroCheckbox>
  );
}
