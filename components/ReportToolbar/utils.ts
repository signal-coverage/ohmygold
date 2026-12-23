import { endOfDay, endOfRecordedDay, isLocalDate } from "@/lib/format";
import { formSchema } from "@/lib/forms/checker";
import type { ReportConfig, ReportContext, ReportOptions, ToolbarValues } from "./types";

const NAMES = ["from", "to", "currency", "recorded", "account"] as const satisfies readonly (keyof ReportOptions)[];

/** Drops the options without a value. */
function present(options: { [Name in keyof ReportOptions]: string | undefined }): ReportOptions {
  return Object.fromEntries(NAMES.flatMap((name) => (options[name] === undefined ? [] : [[name, options[name]]])));
}

/** The options a link asks for. Whatever is missing or makes no sense takes its default. */
export function readOptions(query: Pick<URLSearchParams, "get">, config: ReportConfig, { today, currencies, displayCurrency }: ReportContext): ReportOptions {
  const date = (name: "from" | "to" | "recorded", isAllowed: (day: string) => boolean) => {
    const day = query.get(name);
    return day !== null && isLocalDate(day) && isAllowed(day) ? day : undefined;
  };
  const isDay = config.period === "day";
  const to = date("to", (day) => !isDay || day <= today) ?? (isDay ? undefined : today);
  const latestStart = to === undefined || to > today ? today : to;
  const from = isDay ? undefined : (date("from", (day) => day <= latestStart) ?? (config.period === "range" ? `${latestStart.slice(0, 4)}-01-01` : undefined));
  return present({
    from,
    to,
    currency: config.hasCurrency ? (currencies.find((c) => c.code === query.get("currency"))?.code ?? displayCurrency) : undefined,
    // Recorded up to today is everything there is.
    recorded: date("recorded", (day) => day < today && (from === undefined || day >= from)),
    account: config.accounts?.find((a) => a.value === query.get("account"))?.value,
  });
}

/** Writes them all, defaults included: the link then means the same on another day and to another reader. */
export function toQuery(options: ReportOptions): string {
  return new URLSearchParams(NAMES.flatMap((name) => (options[name] === undefined ? [] : [[name, options[name]]]))).toString();
}

/** The instants the API takes. A day that is not over is left out: the server then uses its own now. */
export function apiDates({ to, recorded }: ReportOptions, { today }: ReportContext): { asOf?: string; recordedUpTo?: string } {
  // A report as recorded on a day is also dated then, unless it names its own day.
  const day = to ?? recorded;
  const isNow = day === undefined || (day === today && recorded === undefined);
  return {
    ...(!isNow && { asOf: endOfDay(day) }),
    ...(recorded !== undefined && { recordedUpTo: endOfRecordedDay(recorded) }),
  };
}

export function toValues({ from = "", to = "", currency, recorded = "", account }: ReportOptions): ToolbarValues {
  return { from, to, currency: currency ?? null, recorded, account: account ?? null };
}

export function optionsSchema(config: ReportConfig, { today, currencies }: ReportContext) {
  return formSchema<ToolbarValues, ReportOptions>((values, check) => {
    const isDay = config.period === "day";
    const optional = (field: "from" | "to" | "recorded") => (values[field] === "" ? undefined : check.localDate(field, values[field]));

    const from = isDay ? undefined : config.period === "range" ? check.localDate("from", values.from) : optional("from");
    if (from && from > today) check.fail("from", "Elija un día que ya haya empezado.");
    const to = isDay ? optional("to") : check.localDate("to", values.to);
    if (isDay && to && to > today) check.fail("to", "Elija un día hasta hoy.");
    if (from && to && to < from) check.fail("to", "Es anterior al inicio.");
    const recorded = optional("recorded");
    if (recorded && recorded > today) check.fail("recorded", "Elija un día hasta hoy.");
    if (recorded && from && recorded < from) check.fail("recorded", "Elija un día igual o posterior al inicio del período.");

    return present({
      from,
      to,
      recorded,
      currency: config.hasCurrency
        ? check.choice(
            "currency",
            values.currency,
            currencies.map((c) => c.code),
            "Elija una moneda.",
          )
        : undefined,
      account:
        config.accounts &&
        check.choice(
          "account",
          values.account,
          config.accounts.map((a) => a.value),
          "Elija una cuenta.",
        ),
    });
  });
}
