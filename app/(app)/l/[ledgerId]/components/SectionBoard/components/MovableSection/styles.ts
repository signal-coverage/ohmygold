import { tv } from "tailwind-variants";

export const movable = tv({
  base: "min-w-0 rounded-3xl",
  variants: {
    // What is left behind while its card follows the pointer.
    isDragging: { true: "opacity-40" },
    isTarget: { true: "ring-2 ring-foreground/30 ring-offset-2 ring-offset-background" },
  },
});
