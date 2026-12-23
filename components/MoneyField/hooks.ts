import { useState } from "react";
import { amountErrorMessage, parseAmountInput } from "@/lib/format";
import type { MoneyFieldProps } from "./types";

/** Complains about an amount only after the reader left the field, and never about one left empty: that is the form's call. */
export function useAmountError({ value, currency, scale, allowNegative, errorMessage }: Pick<MoneyFieldProps, "allowNegative" | "value" | "currency" | "scale" | "errorMessage">) {
  const [isTouched, setTouched] = useState(false);
  const parsed = parseAmountInput(value, scale, { allowNegative });
  const ownError = isTouched && !parsed.ok && parsed.reason !== "EMPTY" ? amountErrorMessage(parsed.reason, { currency, scale }) : undefined;
  return { error: errorMessage ?? ownError, touch: () => setTouched(true) };
}
