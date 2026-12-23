export type BadgeTone = "neutral" | "info" | "success" | "warning" | "danger";

export interface BadgeProps {
  /** Words that carry the status on their own; the tone only reinforces them. */
  children: string;
  tone?: BadgeTone;
}
