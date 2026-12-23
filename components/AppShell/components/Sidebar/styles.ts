import { tv } from "tailwind-variants";

export const sidebar = tv({
  base: "w-full shrink-0 flex-col gap-6 border-separator bg-surface p-4 lg:flex lg:w-64 lg:border-e",
  variants: { isOpen: { true: "flex border-b lg:border-b-0", false: "hidden" } },
});
export const LIST = "flex flex-col gap-1";
export const HEADING = "px-3 pb-2 text-xs font-medium text-muted";
