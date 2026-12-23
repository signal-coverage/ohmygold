import type { RouterOutputs } from "@/lib/trpc/client";

type Overview = RouterOutputs["ledger"]["overview"];
type Summary = RouterOutputs["ledger"]["list"][number];

export const LEDGER_A = "11111111-1111-4111-8111-111111111111";
export const LEDGER_B = "22222222-2222-4222-8222-222222222222";

export function summary(over: Partial<Summary> = {}): Summary {
  return { id: LEDGER_A, name: "Personal", functionalCurrency: "ARS", timezone: "America/Argentina/Buenos_Aires", status: "ACTIVE", role: "OWNER", ...over };
}

export function overview(over: Partial<Omit<Overview, "ledger">> & { ledger?: Partial<Overview["ledger"]> } = {}): Overview {
  return {
    role: "OWNER",
    displayCurrency: "ARS",
    currencies: [
      { code: "ARS", kind: "FIAT", scale: 2 },
      { code: "USD", kind: "FIAT", scale: 2 },
    ],
    members: [{ userId: "user_1", role: "OWNER" }],
    ...over,
    ledger: {
      id: LEDGER_A,
      name: "Personal",
      functionalCurrency: "ARS",
      timezone: "America/Argentina/Buenos_Aires",
      status: "ACTIVE",
      defaultRateSource: "manual",
      rateMaxAgeDays: 7,
      ...over.ledger,
    },
  };
}
