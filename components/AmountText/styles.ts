import { tv } from "tailwind-variants";

export const amountText = tv({
  base: "whitespace-nowrap tabular-nums",
  variants: {
    tone: {
      positive: "text-success-soft-foreground",
      negative: "text-danger-soft-foreground",
      neutral: "",
    },
  },
});
