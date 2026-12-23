"use client";

import { toast } from "@heroui/react";
import { createContext, useContext } from "react";
import { ERROR_TIMEOUT_MS, SUCCESS_TIMEOUT_MS } from "./consts";
import type { ToastApi } from "./types";

export const TOAST_API: ToastApi = {
  success: (message) => void toast.success(message, { timeout: SUCCESS_TIMEOUT_MS }),
  error: (message) => void toast.danger(message, { timeout: ERROR_TIMEOUT_MS }),
};

export const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (api === null) throw new Error("useToast needs a ToastProvider above it");
  return api;
}
