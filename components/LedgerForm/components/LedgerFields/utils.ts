import type { SelectOption } from "@/components/ui/Select";
import { formSchema } from "@/lib/forms/checker";
import type { LedgerValues, SystemCurrencies } from "./types";
import { currencyName } from "@/lib/format/currency";

export function currencyOptions(currencies: SystemCurrencies): SelectOption[] {
  return currencies.map(({ code, name }) => ({ value: code, label: `${code}, ${currencyName(code, name)}` }));
}

export function ledgerSchema(currencies: SystemCurrencies) {
  return formSchema<LedgerValues, { name: string; functionalCurrency: string }>((values, check) => ({
    name: check.text("name", values.name, "Ingrese un nombre.", 120),
    functionalCurrency: check.choice(
      "functionalCurrency",
      values.functionalCurrency,
      currencies.map((c) => c.code),
      "Elija una moneda.",
    ),
  }));
}
