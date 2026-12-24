import { tv } from "tailwind-variants";

export const NAV = "order-last flex w-full justify-center md:order-none md:w-auto";
export const LIST = "flex gap-2";
export const navButton = tv({
  base: "flex size-10 items-center justify-center rounded-full outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus",
  variants: {
    isCurrent: {
      true: "bg-foreground text-background",
      false: "text-muted hover:bg-default hover:text-foreground",
    },
  },
});
export const ICON = "size-5";
