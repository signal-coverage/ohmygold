"use client";

import { Skeleton as HeroSkeleton } from "@heroui/react";
import { LINE, STACK } from "./styles";
import type { SkeletonProps } from "./types";

export function Skeleton({ label = "Cargando", lines = 1 }: SkeletonProps) {
  return (
    <div role="status" aria-label={label} className={STACK}>
      {Array.from({ length: lines }, (_, line) => (
        <HeroSkeleton key={line} aria-hidden="true" className={LINE} />
      ))}
    </div>
  );
}
