"use client";

import { I18nProvider } from "@heroui/react";
import type { ReactNode } from "react";

/** The language of what HeroUI and React Aria write on their own: hidden labels, dates and numbers in their controls. */
export function LocaleProvider({ children }: { children: ReactNode }) {
  return <I18nProvider locale="es-AR">{children}</I18nProvider>;
}
