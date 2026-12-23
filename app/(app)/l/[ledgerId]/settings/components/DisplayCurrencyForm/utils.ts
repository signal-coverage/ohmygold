import { formSchema } from "@/lib/forms/checker";
import type { DisplayCurrencyValues } from "./types";

export function displayCurrencySchema(currencies: readonly { code: string }[]) {
  const codes = currencies.map((c) => c.code);
  return formSchema<DisplayCurrencyValues, { currency: string }>((values, check) => ({ currency: check.choice("currency", values.currency, codes, "Choose a currency.") }));
}
