"use client";

import { Alert as HeroAlert } from "@heroui/react";
import { HERO_STATUS } from "./consts";
import type { AlertProps } from "./types";

export function Alert({ tone, title, children, action }: AlertProps) {
  return (
    <HeroAlert status={HERO_STATUS[tone]} role={tone === "danger" ? "alert" : "status"}>
      <HeroAlert.Indicator />
      <HeroAlert.Content>
        <HeroAlert.Title>{title}</HeroAlert.Title>
        {children !== undefined && <HeroAlert.Description>{children}</HeroAlert.Description>}
      </HeroAlert.Content>
      {action}
    </HeroAlert>
  );
}
