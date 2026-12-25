import { describe, expect, it } from "vitest";
import { ValidationError } from "@/server/application/errors";
import { commandPayload, parsePostCommand, type PostCommand } from "@/server/application/commands";
import { canonicalJson } from "@/server/domain";

const META = { idempotencyKey: "key-1", effectiveAt: "2026-03-10T12:00:00Z", description: "test" };
const usdc = (amount: string) => ({ currency: "USDC", amount });
const ars = (amount: string) => ({ currency: "ARS", amount });

const VALID = {
  OPENING_BALANCE: { type: "OPENING_BALANCE", accountId: "bank-usdc", amount: usdc("100"), cost: { kind: "EXPLICIT", functional: ars("120000") } },
  INCOME: { type: "INCOME", assetAccountId: "bank-usdc", incomeLines: [{ accountId: "income-salary", amount: usdc("1000") }] },
  EXPENSE: { type: "EXPENSE", assetAccountId: "bank-usdc", lines: [{ accountId: "expense-food", amount: usdc("10") }] },
  TRANSFER: { type: "TRANSFER", fromAccountId: "bank-usdc", toAccountId: "wallet-usdc-2", amount: usdc("5") },
  CONVERSION: { type: "CONVERSION", fromAccountId: "bank-usdc", toAccountId: "bank-usd", from: usdc("1000"), to: { currency: "USD", amount: "998" }, executedFunctional: ars("1250000") },
  ADJUSTMENT: { type: "ADJUSTMENT", accountId: "bank-ars", direction: "INCREASE", amount: ars("50"), reason: "cash count" },
} as const;

const issuesOf = (input: unknown): readonly string[] => {
  try {
    parsePostCommand(input);
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return (error as ValidationError).issues;
  }
  throw new Error("expected the command to be rejected");
};

describe("parsePostCommand", () => {
  it.each(Object.entries(VALID))("accepts a %s command", (type, body) => {
    const command = parsePostCommand({ ...META, ...body });
    expect(command.type).toBe(type);
    expect(command.effectiveAt).toEqual(new Date("2026-03-10T12:00:00Z"));
    expect(command.idempotencyKey).toBe("key-1");
  });

  it("rejects amounts that are not plain positive decimal text", () => {
    const base = { ...META, ...VALID.EXPENSE };
    for (const bad of [10, "1e3", "-5", "0", "0.000", " 5", "5 ", "", "abc"]) {
      const input = { ...base, lines: [{ accountId: "expense-food", amount: { currency: "USDC", amount: bad } }] };
      expect(issuesOf(input).length, `amount ${JSON.stringify(bad)} must be rejected`).toBeGreaterThan(0);
    }
  });

  it("rejects an unknown type, a missing key, a zone offset and unknown fields", () => {
    expect(issuesOf({ ...META, type: "GIFT" }).length).toBeGreaterThan(0);
    const { idempotencyKey: _omitted, ...withoutKey } = { ...META, ...VALID.INCOME };
    void _omitted;
    expect(issuesOf(withoutKey).join(" ")).toContain("idempotencyKey");
    expect(issuesOf({ ...META, ...VALID.INCOME, effectiveAt: "2026-03-10T12:00:00+02:00" }).length).toBeGreaterThan(0);
    expect(issuesOf({ ...META, ...VALID.INCOME, surprise: true }).length).toBeGreaterThan(0);
  });

  it("takes exactly one line and no deductions", () => {
    const [earned] = VALID.INCOME.incomeLines;
    const [spent] = VALID.EXPENSE.lines;
    for (const count of [[], [earned, earned]]) expect(issuesOf({ ...META, ...VALID.INCOME, incomeLines: count }).join(" ")).toContain("incomeLines");
    for (const count of [[], [spent, spent]]) expect(issuesOf({ ...META, ...VALID.EXPENSE, lines: count }).join(" ")).toContain("lines");
    expect(issuesOf({ ...META, ...VALID.INCOME, deductionLines: [spent] }).join(" ")).toContain("deductionLines");
  });

  it.each(["INCOME", "EXPENSE", "TRANSFER", "CONVERSION"] as const)("takes a %s with no description, which its category titles", (type) => {
    expect(parsePostCommand({ ...META, ...VALID[type], description: "   " }).description).toBe("");
  });

  it.each(["OPENING_BALANCE", "ADJUSTMENT"] as const)("rejects a blank description for a %s, which has no category", (type) => {
    expect(issuesOf({ ...META, ...VALID[type], description: "   " }).join(" ")).toContain("description");
  });

  it("reports every problem, not only the first", () => {
    expect(issuesOf({ ...META, ...VALID.ADJUSTMENT, description: "", reason: "" }).length).toBeGreaterThanOrEqual(2);
  });

  it("refuses a fee on a transfer and on a conversion", () => {
    const common = { idempotencyKey: "k", effectiveAt: "2026-03-10T12:00:00.000Z", description: "x", fromAccountId: "a", toAccountId: "b" };
    const fee = { amount: { currency: "ARS", amount: "1" }, expenseAccountId: "c" };
    expect(() => parsePostCommand({ ...common, type: "TRANSFER", amount: { currency: "ARS", amount: "10" }, fee })).toThrow(ValidationError);
    expect(() => parsePostCommand({ ...common, type: "CONVERSION", from: { currency: "ARS", amount: "10" }, to: { currency: "USD", amount: "1" }, fee })).toThrow(ValidationError);
  });

  it("requires a reason for every rate override", () => {
    const ok = { ...META, ...VALID.INCOME, rateOverrides: [{ base: "USDC", quote: "ARS", rate: "1300", reason: "bank receipt" }] };
    expect(parsePostCommand(ok).rateOverrides).toHaveLength(1);
    const blank = { ...ok, rateOverrides: [{ base: "USDC", quote: "ARS", rate: "1300", reason: "  " }] };
    expect(issuesOf(blank).length).toBeGreaterThan(0);
  });
});

describe("commandPayload", () => {
  it("drops the idempotency key and serializes the instant as ISO text", () => {
    const payload = commandPayload(parsePostCommand({ ...META, ...VALID.INCOME })) as Record<string, unknown>;
    expect(payload).not.toHaveProperty("idempotencyKey");
    expect(payload.effectiveAt).toBe("2026-03-10T12:00:00.000Z");
    expect(payload.type).toBe("INCOME");
  });

  it("is the same whatever order the caller wrote the keys in", () => {
    const a = parsePostCommand({ ...META, ...VALID.TRANSFER });
    const reordered = Object.fromEntries(Object.entries({ ...META, ...VALID.TRANSFER }).reverse());
    const b = parsePostCommand(reordered);
    expect(canonicalJson(commandPayload(a))).toBe(canonicalJson(commandPayload(b)));
  });

  it("treats equal numbers written differently as the same command", () => {
    const a = parsePostCommand({ ...META, ...VALID.EXPENSE, lines: [{ accountId: "expense-food", amount: usdc("10") }] });
    const b = parsePostCommand({ ...META, ...VALID.EXPENSE, lines: [{ accountId: "expense-food", amount: usdc("10.00") }] });
    expect(canonicalJson(commandPayload(a))).toBe(canonicalJson(commandPayload(b)));
  });

  // The record is append-only and these keys leave the strict schema: a payload holding one could not be read again.
  const rateOverrides = [{ base: "USDC", quote: "ARS", rate: "1300", reason: "bank receipt" }];

  it.each([
    ["cost", VALID.OPENING_BALANCE],
    ["executedFunctional", VALID.CONVERSION],
    ["rateOverrides", { ...VALID.INCOME, rateOverrides }],
  ] as const)("leaves out %s, which is ignored", (key, body) => {
    const command = parsePostCommand({ ...META, ...body });
    expect(command).toHaveProperty(key);
    const payload = commandPayload(command);
    expect(payload).not.toHaveProperty(key);
    expect(parsePostCommand({ ...payload, idempotencyKey: "again" }).type).toBe(command.type);
  });

  it("leaves the ignored keys out at any depth", () => {
    const expense = parsePostCommand({ ...META, ...VALID.EXPENSE });
    const nested = { ...expense, lines: [{ accountId: "expense-food", amount: { ...usdc("10"), cost: ars("1") }, rateOverrides, executedFunctional: ars("1") }] };
    expect(commandPayload(nested as PostCommand).lines).toEqual(VALID.EXPENSE.lines);
  });

  it("differs when any amount differs", () => {
    const a = parsePostCommand({ ...META, ...VALID.EXPENSE });
    const b = parsePostCommand({ ...META, ...VALID.EXPENSE, lines: [{ accountId: "expense-food", amount: usdc("10.01") }] });
    expect(canonicalJson(commandPayload(a))).not.toBe(canonicalJson(commandPayload(b)));
  });
});
