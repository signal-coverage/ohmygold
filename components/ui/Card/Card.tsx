"use client";

import { Card as HeroCard } from "@heroui/react";
import type { CardProps } from "./types";

export function Card({ children, title, description, footer }: CardProps) {
  const hasHeader = title !== undefined || description !== undefined;
  return (
    <HeroCard>
      {hasHeader && (
        <HeroCard.Header>
          {title !== undefined && <HeroCard.Title>{title}</HeroCard.Title>}
          {description !== undefined && <HeroCard.Description>{description}</HeroCard.Description>}
        </HeroCard.Header>
      )}
      <HeroCard.Content>{children}</HeroCard.Content>
      {footer !== undefined && <HeroCard.Footer>{footer}</HeroCard.Footer>}
    </HeroCard>
  );
}
