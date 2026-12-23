"use client";

import { Toast as HeroToast } from "@heroui/react";
import { TOAST_API, ToastContext } from "./hooks";
import type { ToastProviderProps } from "./types";

/** Holds the region where messages appear. Render it once, around the app. */
export function ToastProvider({ children }: ToastProviderProps) {
  return (
    <ToastContext value={TOAST_API}>
      {children}
      <HeroToast.Provider placement="bottom end">
        {/* The default content, except for its close button: HeroUI names it in English. */}
        {({ toast }) => {
          const { title, variant } = toast.content;
          return (
            <HeroToast toast={toast} variant={variant}>
              <HeroToast.Indicator variant={variant} />
              <HeroToast.Content>
                <HeroToast.Title>{title}</HeroToast.Title>
              </HeroToast.Content>
              <HeroToast.CloseButton aria-label="Cerrar" />
            </HeroToast>
          );
        }}
      </HeroToast.Provider>
    </ToastContext>
  );
}
