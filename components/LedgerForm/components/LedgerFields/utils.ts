import type { SelectOption } from "@/components/ui/Select";
import { formSchema } from "@/lib/forms/checker";
import type { LedgerValues, SystemCurrencies } from "./types";

export function currencyOptions(currencies: SystemCurrencies): SelectOption[] {
  return currencies.map(({ code, name }) => ({ value: code, label: `${code}, ${name}` }));
}

export function browserTimezone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Every timezone the browser knows, its own included: some browsers leave "UTC" out of the list. */
export function timezoneOptions(own: string): SelectOption[] {
  return [...new Set([...Intl.supportedValuesOf("timeZone"), own])].sort().map((zone) => ({ value: zone, label: zone }));
}

export function ledgerSchema(currencies: SystemCurrencies, timezones: readonly SelectOption[]) {
  return formSchema<LedgerValues, { name: string; functionalCurrency: string; timezone: string }>((values, check) => ({
    name: check.text("name", values.name, "Enter a name.", 120),
    functionalCurrency: check.choice(
      "functionalCurrency",
      values.functionalCurrency,
      currencies.map((c) => c.code),
      "Choose a currency.",
    ),
    timezone: check.choice(
      "timezone",
      values.timezone,
      timezones.map((t) => t.value),
      "Choose a timezone.",
    ),
  }));
}
