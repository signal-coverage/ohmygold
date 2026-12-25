import { tv } from "tailwind-variants";

export const home = tv({
  base: "flex flex-col gap-6",
  variants: {
    // The board scrolls column by column: its size is the room left in the window, whatever it holds.
    fillsWindow: { true: "lg:flex-1 lg:[contain:size]" },
  },
});
