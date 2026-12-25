import { tv } from "tailwind-variants";

export const movable = tv({
  // The cards of a column share its spare height, and never take less than what they hold.
  base: "flex min-w-0 flex-col rounded-3xl lg:flex-[1_0_auto]",
  variants: {
    // What is left behind while its card follows the pointer.
    isDragging: { true: "opacity-40" },
    isTarget: { true: "ring-2 ring-foreground/30 ring-offset-2 ring-offset-background" },
  },
});
