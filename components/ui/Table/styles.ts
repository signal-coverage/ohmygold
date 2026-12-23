import { tableVariants } from "@heroui/styles";
import { tv } from "tailwind-variants";

export const heroTable = tableVariants({ variant: "primary" });

export const cellAlign = tv({
  variants: {
    align: {
      start: "text-start font-normal",
      end: "text-end font-normal tabular-nums",
    },
  },
  defaultVariants: { align: "start" },
});

export const EMPTY_CELL = "py-8 text-center text-muted";
export const FOOTER_ROW = "font-semibold";
