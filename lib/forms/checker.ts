import { z, type ZodType } from "zod";
import { amountErrorMessage, parseAmountInput, toInstant, type LocalDateTime } from "@/lib/format";

/** A currency as the forms need it. */
export interface Scaled {
  code: string;
  scale: number;
}

const NOT_ZERO = "Enter an amount greater than zero.";

/**
 * Reads the fields of a form into what the API takes. Each method returns the clean value, or an empty string after
 * noting the problem on its field: the caller builds its result without branching, and it is dropped if anything failed.
 */
export interface Checker<Values> {
  fail: (field: keyof Values & string, message: string) => "";
  text: (field: keyof Values & string, value: string, missing: string, max?: number) => string;
  choice: (field: keyof Values & string, value: string | null, allowed: readonly string[], missing: string) => string;
  /** R7: more than zero, within the currency's decimals. */
  positiveAmount: (field: keyof Values & string, value: string, currency: Scaled) => string;
  instant: (field: keyof Values & string, value: LocalDateTime, timezone: string) => string;
}

export function formSchema<Values extends object, Output>(build: (values: Values, check: Checker<Values>) => Output): ZodType<Output> {
  return z.custom<Values>().transform((values, context) => {
    let failed = false;
    const fail: Checker<Values>["fail"] = (field, message) => {
      failed = true;
      context.addIssue({ code: "custom", path: [field], message });
      return "";
    };
    const output = build(values, {
      fail,
      text(field, value, missing, max = 500) {
        const text = value.trim();
        if (text === "") return fail(field, missing);
        return text.length > max ? fail(field, `Use at most ${max} characters.`) : text;
      },
      choice: (field, value, allowed, missing) => (value !== null && allowed.includes(value) ? value : fail(field, missing)),
      positiveAmount(field, value, { code, scale }) {
        const parsed = parseAmountInput(value, scale);
        if (!parsed.ok) return fail(field, amountErrorMessage(parsed.reason, { currency: code, scale }));
        return /[1-9]/.test(parsed.value) ? parsed.value : fail(field, NOT_ZERO);
      },
      instant(field, { date, time }, timezone) {
        try {
          return toInstant(date, time, timezone);
        } catch {
          return fail(field, "Enter a date and a time that exist.");
        }
      },
    });
    return failed ? z.NEVER : output;
  });
}
