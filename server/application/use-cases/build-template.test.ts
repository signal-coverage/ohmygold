import { describe, expect, it } from "vitest";
import { parsePostCommand } from "@/server/application/commands";
import { SYSTEM_ACCOUNT_SPECS } from "@/server/application/system-keys";
import { buildTemplate } from "@/server/application/use-cases/build-template";
import { EXAMPLE_PREFIX } from "@/server/application/workbook/schema";
import { RULE_VERSION } from "@/server/domain";

const isExample = (row: { key?: string; accountKey?: string }) => (row.key ?? row.accountKey)!.startsWith(EXAMPLE_PREFIX);

describe("buildTemplate", () => {
  it("leaves the functional currency for the user to choose", () => {
    const { meta } = buildTemplate({ exportCode: "code", exportedAt: new Date("2026-03-10T15:00:00.000Z") });
    expect(meta).toEqual({ schemaVersion: 2, exportCode: "code", functionalCurrency: "", ruleVersion: RULE_VERSION, exportedAt: "2026-03-10T15:00:00.000Z" });
  });

  it("gives every download its own export code", () => {
    expect(buildTemplate().meta.exportCode).not.toBe(buildTemplate().meta.exportCode);
  });

  it("marks its examples in Spanish and gives categories the subtype the application gives them", () => {
    const { accounts, categories } = buildTemplate();
    expect(accounts.filter(isExample).map((a) => a.key)).toEqual(["EJEMPLO-CTA-1", "EJEMPLO-CTA-2"]);
    expect(buildTemplate().rates.map((r) => r.key)).toEqual(["EJEMPLO-TC-1", "EJEMPLO-TC-2"]);
    expect(categories.filter(isExample).map((a) => a.subtype)).toEqual(["CUSTOM", "CUSTOM"]);
  });

  it("has two rows marked as examples in every sheet of the user's own data", () => {
    const { accounts, categories, rates, operations, journal } = buildTemplate();
    for (const rows of [accounts, categories, rates, operations, journal]) expect(rows.filter(isExample)).toHaveLength(2);
    for (const rows of [rates, operations, journal]) expect(rows.every(isExample)).toBe(true);
  });

  it("brings the accounts every ledger owns and the currency catalog as real rows", () => {
    const { accounts, categories, currencies } = buildTemplate();
    const system = [...accounts, ...categories].filter((a) => a.systemKey !== undefined);
    expect(system.map((a) => a.systemKey).sort()).toEqual(SYSTEM_ACCOUNT_SPECS.map((s) => s.key).sort());
    expect(system.some(isExample)).toBe(false);
    expect(currencies.map((c) => c.code)).toEqual(expect.arrayContaining(["ARS", "USD", "BTC"]));
  });

  it("shows examples that are valid commands on accounts the template defines", () => {
    const { accounts, categories, operations } = buildTemplate();
    const keys = new Set([...accounts, ...categories].map((a) => a.key));
    for (const row of operations) {
      const command = parsePostCommand({ ...row.payload, idempotencyKey: "k" });
      expect(command).toMatchObject({ type: row.type, description: row.description });
      expect(command.effectiveAt.toISOString()).toBe(row.effectiveAt);
      for (const [key] of JSON.stringify(row.payload).matchAll(/EJEMPLO-(CTA|CAT)-\d/g)) expect(keys).toContain(key);
    }
  });

  it("numbers the rows of each sheet from 2", () => {
    const template = buildTemplate();
    for (const rows of [template.currencies, template.accounts, template.categories, template.rates, template.operations, template.journal]) {
      expect(rows.map((r) => r.at.row)).toEqual(rows.map((_, i) => i + 2));
    }
  });
});
