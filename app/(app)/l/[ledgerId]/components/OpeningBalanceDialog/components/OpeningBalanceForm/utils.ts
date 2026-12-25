import { formSchema, type Scaled } from "@/lib/forms/checker";
import type { OpeningFigures, OpeningValues } from "./types";

export function openingSchema(currency: Scaled, isForeign: boolean) {
  return formSchema<OpeningValues, OpeningFigures>((values, check) => {
    const amount = check.positiveAmount("amount", values.amount, currency);
    if (!isForeign) return { amount };
    return { amount, rate: check.rate("rate", values.rate) };
  });
}
