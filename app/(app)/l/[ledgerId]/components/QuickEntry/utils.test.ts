import { describe, expect, it } from "vitest";
import { account } from "@/lib/testing/accounts";
import { EMPTY_VALUES } from "./consts";
import type { Book, QuickEntryValues } from "./types";
import { destinations, onDay, rateLine } from "./utils";

describe("onDay", () => {
  it.each([
    [undefined, "2026-12-22T18:00:42.123Z"],
    ["2026-12-22", "2026-12-22T18:00:42.123Z"],
    ["2026-12-15", "2026-12-15T18:00:42.123Z"],
  ])("moves an instant of the 22nd to the date %s, at its own time of day", (date, expected) => {
    expect(onDay("2026-12-22T18:00:42.123Z", date)).toBe(expected);
  });

  it("leaves an instant of that day exactly as it is written", () => {
    expect(onDay("2026-12-22T18:00:00Z", "2026-12-22")).toBe("2026-12-22T18:00:00Z");
  });
});

const pesos = account(1, { name: "Pesos", kind: "ASSET", currency: "ARS" });
const dollars = account(2, { name: "Dólares", kind: "ASSET", currency: "USD" });
const bitcoin = account(3, { name: "Bitcoin", kind: "ASSET", currency: "BTC" });
const currencies = [
  { code: "ARS", scale: 2 },
  { code: "USD", scale: 2 },
  { code: "BTC", scale: 8 },
];
const book: Book = { accounts: [pesos, dollars, bitcoin], categories: [], currencies, functional: "ARS" };

describe("destinations of a conversion", () => {
  it("are every account in another currency, neither of the two having to be the functional one", () => {
    expect(destinations("CONVERSION", dollars.id, book).map((a) => a.name)).toEqual(["Pesos", "Bitcoin"]);
  });
});

describe("rateLine", () => {
  const values = (over: Partial<QuickEntryValues>): QuickEntryValues => ({ ...EMPTY_VALUES, accountId: pesos.id, toAccountId: dollars.id, amount: "125.000", received: "100", ...over });

  it("gives the rate of the two figures as typed", () => {
    expect(rateLine(values({}), book)).toBe("1 USD = 1.250 ARS");
    expect(rateLine(values({ accountId: dollars.id, toAccountId: bitcoin.id, amount: "1.000", received: "0,0125" }), book)).toBe("1 BTC = 80.000 USD");
  });

  it.each([
    ["nothing has been received", { received: "" }],
    ["nothing has been given", { amount: "" }],
    ["a figure cannot be read", { received: "1,0,0" }],
    ["a figure is zero", { received: "0" }],
    ["no destination is chosen", { toAccountId: null }],
    ["both sides are in one currency", { toAccountId: pesos.id }],
  ])("says nothing while %s", (_when, over) => {
    expect(rateLine(values(over), book)).toBeUndefined();
  });
});
