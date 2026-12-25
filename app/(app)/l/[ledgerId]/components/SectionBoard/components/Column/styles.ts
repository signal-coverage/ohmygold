import { tv } from "tailwind-variants";

export const column = tv({
  base: [
    // Tall enough to drop into when it holds nothing.
    "flex min-h-24 min-w-0 flex-col gap-6 rounded-3xl outline-2 outline-offset-4 outline-transparent",
    // Side by side each scrolls on its own. The margin and padding keep the cards' rings and shadows from being clipped.
    "lg:-m-2 lg:min-h-0 lg:overflow-y-auto lg:p-2 lg:-outline-offset-2 lg:[scrollbar-width:thin]",
  ],
  variants: {
    isOpen: { true: "outline-dashed outline-border" },
    isTarget: { true: "outline-dashed outline-foreground/40" },
  },
});
