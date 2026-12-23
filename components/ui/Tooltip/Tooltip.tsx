"use client";

import { Tooltip as HeroTooltip } from "@heroui/react";
import { SHOW_DELAY_MS } from "./consts";
import type { TooltipProps } from "./types";

export function Tooltip({ content, children }: TooltipProps) {
  return (
    <HeroTooltip delay={SHOW_DELAY_MS}>
      {children}
      <HeroTooltip.Content>{content}</HeroTooltip.Content>
    </HeroTooltip>
  );
}
