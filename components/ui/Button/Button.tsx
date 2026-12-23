"use client";

import { Button as HeroButton } from "@heroui/react";
import { Spinner } from "@/components/ui/Spinner";
import { Tooltip } from "@/components/ui/Tooltip";
import type { ButtonProps } from "./types";

export function Button({
  children,
  variant = "primary",
  size = "md",
  type = "button",
  isDisabled,
  isLoading = false,
  disabledReason,
  isFullWidth,
  isIconOnly,
  ariaLabel,
  ariaExpanded,
  ariaControls,
  onPress,
}: ButtonProps) {
  const isExplained = disabledReason !== undefined;
  const button = (
    <HeroButton
      variant={variant}
      size={size}
      type={isExplained ? "button" : type}
      isDisabled={isDisabled && !isExplained}
      isPending={isLoading}
      isIconOnly={isIconOnly}
      fullWidth={isFullWidth}
      aria-label={ariaLabel}
      aria-expanded={ariaExpanded}
      aria-controls={ariaControls}
      aria-disabled={isExplained || undefined}
      onPress={isExplained ? undefined : onPress}
    >
      {isLoading && <Spinner size="sm" color="current" />}
      {children}
    </HeroButton>
  );
  return isExplained ? <Tooltip content={disabledReason}>{button}</Tooltip> : button;
}
