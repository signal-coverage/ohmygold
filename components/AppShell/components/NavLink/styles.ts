import { tv } from "tailwind-variants";

export const navLink = tv({
  base: "flex items-center gap-3 rounded-lg px-3 py-2 text-sm outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus",
  variants: {
    isCurrent: {
      true: "bg-default font-semibold text-foreground",
      false: "text-muted hover:bg-default/50 hover:text-foreground",
    },
  },
});
export const ICON = "size-5 shrink-0";
