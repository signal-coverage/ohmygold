"use client";

import { Card as HeroCard } from "@heroui/react";
import type { CardProps } from "./types";

export function Card({ children, title, description, footer }: CardProps) {
  const hasHeader = title !== undefined || description !== undefined;
  return (
    <HeroCard>
      {hasHeader && (
        <HeroCard.Header>
          {/* A card is a section of its page, whose title is the h1. HeroUI would make this an h3. */}
          {title !== undefined && <HeroCard.Title<"h2"> render={(props) => <h2 {...props} />}>{title}</HeroCard.Title>}
          {description !== undefined && <HeroCard.Description>{description}</HeroCard.Description>}
        </HeroCard.Header>
      )}
      <HeroCard.Content>{children}</HeroCard.Content>
      {footer !== undefined && <HeroCard.Footer>{footer}</HeroCard.Footer>}
    </HeroCard>
  );
}
