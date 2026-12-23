"use client";

import { Spinner as HeroSpinner } from "@heroui/react";
import type { SpinnerProps } from "./types";

export function Spinner({ label = "Cargando", size = "md", color = "accent" }: SpinnerProps) {
  return <HeroSpinner aria-label={label} size={size} color={color} />;
}
