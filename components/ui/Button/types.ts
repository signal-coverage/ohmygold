import type { ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  type?: "button" | "submit";
  isDisabled?: boolean;
  /** Busy: keeps focus and announces it, but ignores presses and never submits. */
  isLoading?: boolean;
  /**
   * Why the action is unavailable. The button stays focusable, so the reason reaches keyboard and screen reader
   * users as a tooltip, but it cannot be pressed or submit a form.
   */
  disabledReason?: string;
  isFullWidth?: boolean;
  isIconOnly?: boolean;
  /** Required when the content is only an icon. */
  ariaLabel?: string;
  /** For a button that shows and hides something: whether it is shown, and the id of what it controls. */
  ariaExpanded?: boolean;
  ariaControls?: string;
  onPress?: () => void;
}
