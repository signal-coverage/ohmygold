import { describe, expect, it } from "vitest";
import { Money } from "@/server/domain/money/money";
import { d } from "@/server/domain/money/decimal";
import { overrideRate, identityRate } from "@/server/domain/rates/rates";
import { InvalidRateError } from "@/server/domain/rates/rates";
import { valuePosting } from "@/server/domain/ledger/valuation";
import { ARS, USD, USDC, at } from "@/server/domain/testing/fixtures";

const when = at("2026-03-10T12:00:00Z");
const snap = (rate: string) => overrideRate({ rate, at: when, source: "TEST", reason: "fixture" });

describe("valuePosting", () => {
  it("values a foreign amount at the rate in functional currency", () => {
    const p = valuePosting({ accountId: "bank-usdc", amount: Money.of("1000", USDC), functional: ARS, rate: snap("1200") });
    expect(p.amount.toString()).toBe("1000");
    expect(p.functionalAmount.toString()).toBe("1200000");
    expect(p.currency).toBe(USDC);
  });

  it("keeps the sign of a credit", () => {
    const p = valuePosting({ accountId: "bank-usdc", amount: Money.of("1000", USDC).negate(), functional: ARS, rate: snap("1200") });
    expect(p.functionalAmount.toString()).toBe("-1200000");
  });

  it("recovers an executed functional value from an 18-decimal implied rate", () => {
    const p = valuePosting({ accountId: "bank-usd", amount: Money.of("998", USD), functional: ARS, rate: snap("1252.505010020040080160") });
    expect(p.functionalAmount.toString()).toBe("1250000");
  });

  it("rounds the functional amount half-even at the functional scale", () => {
    const p = valuePosting({ accountId: "bank-usd", amount: Money.of("0.01", USD), functional: ARS, rate: snap("1.5") });
    expect(p.functionalAmount.toString()).toBe("0.02");
    const q = valuePosting({ accountId: "bank-usd", amount: Money.of("0.01", USD), functional: ARS, rate: snap("0.5") });
    expect(q.functionalAmount.toString()).toBe("0");
  });

  it("requires rate 1 when the posting is already in the functional currency", () => {
    expect(() => valuePosting({ accountId: "bank-ars", amount: Money.of("10", ARS), functional: ARS, rate: snap("2") })).toThrow(InvalidRateError);
    const ok = valuePosting({ accountId: "bank-ars", amount: Money.of("10", ARS), functional: ARS, rate: identityRate(when) });
    expect(ok.functionalAmount.equals(d("10"))).toBe(true);
  });
});
