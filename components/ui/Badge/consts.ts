import type { BadgeTone } from "./types";

export const CHIP_COLOR = {
  neutral: "default",
  info: "accent",
  success: "success",
  warning: "warning",
  danger: "danger",
} as const satisfies Record<BadgeTone, string>;
