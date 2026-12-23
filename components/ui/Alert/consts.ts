import type { AlertTone } from "./types";

export const HERO_STATUS = {
  info: "accent",
  success: "success",
  warning: "warning",
  danger: "danger",
} as const satisfies Record<AlertTone, string>;
