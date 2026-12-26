import { formSchema, type Scaled } from "@/lib/forms/checker";
import type { OpeningFigures, OpeningValues } from "./types";

export function openingSchema(currency: Scaled) {
  return formSchema<OpeningValues, OpeningFigures>((values, check) => ({ amount: check.positiveAmount("amount", values.amount, currency) }));
}
