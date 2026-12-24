import { tv } from "tailwind-variants";

export const column = tv({
  // Tall enough to drop into when it holds nothing.
  base: "flex min-h-24 min-w-0 flex-col gap-6 rounded-3xl outline-2 outline-offset-4 outline-transparent",
  variants: {
    isOpen: { true: "outline-dashed outline-border" },
    isTarget: { true: "outline-dashed outline-foreground/40" },
  },
});
