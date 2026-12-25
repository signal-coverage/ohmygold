import { describe, expect, it } from "vitest";
import { d } from "@/server/domain/money/decimal";
import { DAY, acct, entry, rate } from "@/server/domain/reports/fixtures";
import { netWorth } from "@/server/domain/reports/net-worth";
import { valueAmount } from "@/server/domain/reports/valuation";

const POLICY = { source: "MANUAL", maxAgeMs: 7 * DAY };
const AS_OF = new Date("2026-03-10T23:59:59.999Z");

describe("valueAmount", () => {
  const rates = [rate("r1", "USDC", "ARS", "1200.5", "2026-03-09T00:00:00Z")];

  it("converts at the latest rate and rounds half-even to the target scale", () => {
    const valued = valueAmount(rates, d("0.333333"), "USDC", "ARS", AS_OF, POLICY, 2);
    expect(valued).toMatchObject({ value: "400.17", rate: { origin: "TABLE", rateId: "r1" } });
  });

  it("is the identity for the same currency", () => {
    expect(valueAmount([], d("10.005"), "ARS", "ARS", AS_OF, POLICY, 2)).toMatchObject({ value: "10.00" });
  });

  it("reports the reason instead of throwing when a rate is missing or stale", () => {
    expect(valueAmount([], d("1"), "USDC", "ARS", AS_OF, POLICY, 2)).toEqual({ unvalued: "RATE_NOT_FOUND" });
    expect(valueAmount(rates, d("1"), "USDC", "ARS", new Date("2026-04-10T00:00:00Z"), POLICY, 2)).toEqual({ unvalued: "RATE_STALE" });
  });

  it("never uses a rate from another source or from the future", () => {
    expect(valueAmount([rate("x", "USDC", "ARS", "999", "2026-03-09T00:00:00Z", { source: "BNA" })], d("1"), "USDC", "ARS", AS_OF, POLICY, 2)).toEqual({ unvalued: "RATE_NOT_FOUND" });
    expect(valueAmount([rate("y", "USDC", "ARS", "999", "2026-03-11T00:00:00Z")], d("1"), "USDC", "ARS", AS_OF, POLICY, 2)).toEqual({ unvalued: "RATE_NOT_FOUND" });
  });
});

describe("netWorth", () => {
  const accounts = [
    acct("bank", "ASSET", { name: "Banco", currency: "ARS" }),
    acct("cash", "ASSET", { name: "Efectivo", currency: "ARS" }),
    acct("card", "LIABILITY", { name: "Tarjeta", currency: "ARS" }),
    acct("usd", "ASSET", { name: "Dólares", currency: "USD" }),
    acct("btc", "ASSET", { name: "Bitcoin", currency: "BTC" }),
    acct("zero", "ASSET", { currency: "ARS" }),
    acct("clr", "ASSET", { currency: "USD", system: true }),
    acct("open", "EQUITY", { system: true }),
    acct("sal", "INCOME"),
  ];
  let seq = 0;
  /** `amount` into the account, out of the equity account, so the entry adds to zero. */
  const put = (accountId: string, currency: string, amount: string, at = "2026-03-01T00:00:00Z") => {
    const other = d(amount).negated().toFixed();
    return entry({ id: `e${++seq}`, seq, at, lines: [[accountId, currency, amount, amount], ["open", currency, other, other]] });
  };
  const HELD = [
    put("bank", "ARS", "150000"),
    put("cash", "ARS", "5000"),
    put("card", "ARS", "-20000"),
    put("usd", "USD", "500"),
    put("btc", "BTC", "0.00000001"),
  ];
  const report = (entries = HELD, order: readonly string[] = ["ARS", "USD", "BTC"]) => netWorth({ accounts, entries, asOf: AS_OF, order });

  it("lists what is held in each currency with a total of its own, and none across currencies", () => {
    expect(report()).toStrictEqual({
      asOf: "2026-03-10T23:59:59.999Z",
      currencies: [
        {
          currency: "ARS",
          lines: [
            { accountId: "bank", name: "Banco", kind: "ASSET", balance: "150000" },
            { accountId: "cash", name: "Efectivo", kind: "ASSET", balance: "5000" },
            { accountId: "card", name: "Tarjeta", kind: "LIABILITY", balance: "-20000" },
          ],
          total: "135000",
        },
        { currency: "USD", lines: [{ accountId: "usd", name: "Dólares", kind: "ASSET", balance: "500" }], total: "500" },
        { currency: "BTC", lines: [{ accountId: "btc", name: "Bitcoin", kind: "ASSET", balance: "0.00000001" }], total: "0.00000001" },
      ],
    });
  });

  it("lists the currencies in the order asked for", () => {
    expect(report(HELD, ["BTC", "USD", "ARS"]).currencies.map((c) => c.currency)).toEqual(["BTC", "USD", "ARS"]);
  });

  it("leaves out what is dated after asOf", () => {
    const after = [put("bank", "ARS", "1", "2026-03-11T00:00:00Z"), put("usd", "USD", "1", "2026-03-11T00:00:00Z")];
    expect(report([...HELD, ...after])).toEqual(report());
  });

  it("leaves out system accounts, income and zero balances, and a currency with nothing left", () => {
    const entries = [put("bank", "ARS", "10"), put("zero", "ARS", "4"), put("zero", "ARS", "-4"), put("clr", "USD", "5"), put("sal", "ARS", "-10")];
    expect(report(entries).currencies).toEqual([{ currency: "ARS", lines: [{ accountId: "bank", name: "Banco", kind: "ASSET", balance: "10" }], total: "10" }]);
  });
});
