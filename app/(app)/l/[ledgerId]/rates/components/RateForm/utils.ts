import { formSchema } from "@/lib/forms/checker";
import { toLocalDateTime } from "@/lib/format";
import type { Rate } from "../RatesScreen/types";
import type { NewRate, RateBook, RateValues } from "./types";

/** What a correction takes from the rate it supersedes. The API asks for the same pair and source. */
export function valuesOf(target: Rate): Pick<RateValues, "base" | "quote" | "source" | "at" | "supersedesId"> {
  return { base: target.base, quote: target.quote, source: target.source, at: toLocalDateTime(target.effectiveAt), supersedesId: target.id };
}

export function rateSchema({ inForce, currencies }: RateBook) {
  const codes = currencies.map((c) => c.code);
  return formSchema<RateValues, NewRate>((values, check) => {
    const target = values.isCorrection ? inForce.find((r) => r.id === values.supersedesId) : undefined;
    if (values.isCorrection && target === undefined) check.fail("supersedesId", "Elija el tipo de cambio que corrige.");
    // Without a target its pair is unknown, and that is already the problem shown.
    const isPairAsked = !values.isCorrection;
    const base = isPairAsked ? check.choice("base", values.base, codes, "Elija una moneda.") : (target?.base ?? "");
    const quote = isPairAsked ? check.choice("quote", values.quote, codes, "Elija una moneda.") : (target?.quote ?? "");
    if (base !== "" && base === quote) check.fail("quote", "Elija dos monedas distintas.");
    const source = isPairAsked ? check.text("source", values.source, "Indique de dónde sale el tipo de cambio.", 60) : (target?.source ?? "");
    const rate = check.rate("rate", values.rate);
    const effectiveAt = check.instant("at", values.at, target?.effectiveAt);
    const isTaken = (r: Rate) => r.base === base && r.quote === quote && r.source === source && Date.parse(r.effectiveAt) === Date.parse(effectiveAt);
    if (isPairAsked && inForce.some(isTaken)) check.fail("at", "Ya hay un tipo de cambio de esta fuente para ese momento. Corrija ese o elija otra hora.");
    return { base, quote, rate, effectiveAt, source, sourceType: "MANUAL", ...(target !== undefined && { supersedesId: target.id }) };
  });
}
