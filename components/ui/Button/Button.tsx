"use client";

import { Button as HeroButton } from "@heroui/react";
import type { ButtonProps } from "./types";

export function Button({ children, variant = "primary", size = "md", type = "button", isDisabled, onPress }: ButtonProps) {
  return (
    <HeroButton variant={variant} size={size} type={type} isDisabled={isDisabled} onPress={onPress}>
      {children}
    </HeroButton>
  );
}
