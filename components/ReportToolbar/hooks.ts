import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { nowIn } from "@/lib/format";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import type { ReportConfig, ReportContext, ReportToolbarProps, ToolbarValues } from "./types";
import { apiDates, optionsSchema, readOptions, toQuery, toValues } from "./utils";

/** The options of a report, kept in the URL so it can be shared. Needs a `<Suspense>` above it (`useSearchParams`). */
export function useReportOptions(config: ReportConfig): ReportToolbarProps & { dates: ReturnType<typeof apiDates> } {
  const { ledger, currencies, displayCurrency } = useCurrentLedger();
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams();
  const context: ReportContext = { today: nowIn(ledger.timezone).date, timezone: ledger.timezone, currencies, displayCurrency };
  const options = readOptions(query, config, context);
  return { config, context, options, dates: apiDates(options, context), onApply: (next) => router.push(`${pathname}?${toQuery(next)}`) };
}

/** The form's own draft. It starts over when the URL changes under it, as on going back. */
export function useToolbarForm({ config, context, options, onApply }: ReportToolbarProps) {
  const form = useForm({ schema: optionsSchema(config, context), initial: toValues(options), onSubmit: onApply });
  const asked = toQuery(options);
  const [shown, setShown] = useState(asked);
  if (shown !== asked) {
    setShown(asked);
    for (const [field, value] of Object.entries(toValues(options))) form.setField(field as keyof ToolbarValues, value);
  }
  return form;
}
