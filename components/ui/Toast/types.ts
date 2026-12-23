import type { ReactNode } from "react";

export interface ToastApi {
  success: (message: string) => void;
  error: (message: string) => void;
}

export interface ToastProviderProps {
  children: ReactNode;
}
