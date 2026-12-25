import type { RouterOutputs } from "@/lib/trpc/client";
import { uuid } from "./accounts";

export type TestCategory = RouterOutputs["category"]["list"][number];

export function category(n: number, type: TestCategory["type"], name: string, over: Partial<TestCategory> = {}): TestCategory {
  return { id: uuid(3000 + n), type, name, icon: "other", colour: "neutral", movements: 0, ...over };
}

/** The one `HEALTH_CATEGORY` of the journal's entries refers to. */
export const PHARMACY = category(1, "EXPENSE", "Pharmacy", { icon: "health", colour: "sky" });
export const GROCERIES = category(2, "EXPENSE", "Groceries");
export const PAY = category(3, "INCOME", "Pay");
export const SAVING = category(4, "TRANSFER", "Saving");
export const EXCHANGE = category(5, "CONVERSION", "Exchange");

export const CATEGORIES = [PHARMACY, GROCERIES, PAY, SAVING, EXCHANGE];
