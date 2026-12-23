export interface SpinnerProps {
  /** What is loading, for screen readers. */
  label?: string;
  size?: "sm" | "md" | "lg";
  /** `current` follows the surrounding text colour, for use inside a button. */
  color?: "accent" | "current";
}
