import type { ReactNode } from "react";

export interface ModalProps {
  title: string;
  children: ReactNode;
  isOpen: boolean;
  /** Called on Escape, the close button and a click outside. */
  onClose: () => void;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}
