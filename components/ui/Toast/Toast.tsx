"use client";

import { Toast as HeroToast } from "@heroui/react";
import { TOAST_API, ToastContext } from "./hooks";
import type { ToastProviderProps } from "./types";

/** Holds the region where messages appear. Render it once, around the app. */
export function ToastProvider({ children }: ToastProviderProps) {
  return (
    <ToastContext value={TOAST_API}>
      {children}
      <HeroToast.Provider placement="bottom end" />
    </ToastContext>
  );
}
