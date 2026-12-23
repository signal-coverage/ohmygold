import type { ReactNode } from "react";

export type AlertTone = "info" | "success" | "warning" | "danger";

export interface AlertProps {
  tone: AlertTone;
  title: string;
  children?: ReactNode;
  /** A control that resolves the problem, such as "Add rate". */
  action?: ReactNode;
}
