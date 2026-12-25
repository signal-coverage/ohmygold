import { describe, expect, it } from "vitest";
import { parsePostCommand } from "@/server/application/commands";
import { SYSTEM_ACCOUNT_SPECS, SYSTEM_KEYS } from "@/server/application/system-keys";
import { testWorld } from "@/server/application/testing/deps";
import { OWNER } from "@/server/application/testing/fixtures";
import { FILE_HASH } from "@/server/application/testing/rich-ledger";
import { buildTemplate } from "@/server/application/use-cases/build-template";
import { previewImport } from "@/server/application/use-cases/preview-import";
import type { WorkbookData } from "@/server/application/workbook/model";
import { EXAMPLE_PREFIX } from "@/server/application/workbook/schema";
import { RULE_VERSION } from "@/server/domain";

const isExample = (row: { key?: string; accountKey?: string }) => (row.key ?? row.accountKey)!.startsWith(EXAMPLE_PREFIX);

describe("buildTemplate", () => {
  it("leaves the functional currency for the user to choose", () => {
    const { meta } = buildTemplate({ exportCode: "code", exportedAt: new Date("2026-03-10T15:00:00.000Z") });
    expect(meta).toEqual({ schemaVersion: 3, exportCode: "code", functionalCurrency: "", ruleVersion: RULE_VERSION, exportedAt: "2026-03-10T15:00:00.000Z" });
  });

  it("gives every download its own export code", () => {
    expect(buildTemplate().meta.exportCode).not.toBe(buildTemplate().meta.exportCode);
  });

  it("marks its examples in Spanish and shows one category of spending and one of income", () => {
    const { accounts, categories } = buildTemplate();
    expect(accounts.filter(isExample).map((a) => a.key)).toEqual(["EJEMPLO-CTA-1", "EJEMPLO-CTA-2"]);
    expect(buildTemplate().rates.map((r) => r.key)).toEqual(["EJEMPLO-TC-1", "EJEMPLO-TC-2"]);
    expect(categories).toMatchObject([
      { key: "EJEMPLO-CAT-1", type: "EXPENSE", name: "Comida", status: "ACTIVE" },
      { key: "EJEMPLO-CAT-2", type: "INCOME", name: "Sueldo", status: "ACTIVE" },
    ]);
  });

  it("has two rows marked as examples in every sheet of the user's own data", () => {
    const { accounts, categories, rates, operations, journal } = buildTemplate();
    for (const rows of [accounts, categories, rates, operations, journal]) expect(rows.filter(isExample)).toHaveLength(2);
    for (const rows of [categories, rates, operations, journal]) expect(rows.every(isExample)).toBe(true);
  });

  it("brings the accounts every ledger owns and the currency catalog as real rows", () => {
    const { accounts, currencies } = buildTemplate();
    const system = accounts.filter((a) => a.systemKey !== undefined);
    expect(system.map((a) => a.systemKey).sort()).toEqual(SYSTEM_ACCOUNT_SPECS.map((s) => s.key).sort());
    expect(system.some(isExample)).toBe(false);
    expect(currencies.map((c) => c.code)).toEqual(expect.arrayContaining(["ARS", "USD", "BTC"]));
  });

  it("shows examples that are valid commands on accounts the template defines", () => {
    const { accounts, operations } = buildTemplate();
    const keys = new Set(accounts.map((a) => a.key));
    for (const row of operations) {
      const command = parsePostCommand({ ...row.payload, idempotencyKey: "k" });
      expect(command).toMatchObject({ type: row.type, description: row.description });
      expect(command.effectiveAt.toISOString()).toBe(row.effectiveAt);
      for (const [key] of JSON.stringify(row.payload).matchAll(/EJEMPLO-CTA-\d/g)) expect(keys).toContain(key);
    }
  });

  const gastosOf = (template: WorkbookData) => template.accounts.find((a) => a.systemKey === SYSTEM_KEYS.expenses)!;

  it("spends its example on the Gastos account, under an example category", () => {
    const template = buildTemplate();
    const expense = template.operations.find((o) => o.type === "EXPENSE")!;
    expect(expense.category).toBe("EJEMPLO-CAT-1");
    expect(expense.payload.lines).toEqual([{ accountId: gastosOf(template).key, amount: { currency: "ARS", amount: "250.5" } }]);
  });

  it("has a Journal its examples add up to, once they have keys of their own", async () => {
    const template = buildTemplate();
    const gastos = gastosOf(template).key;
    // The total of the Gastos account is marked as an example too, though the account itself is not one.
    const mine = JSON.parse(JSON.stringify(template).replaceAll(`${EXAMPLE_PREFIX}-${gastos}`, gastos).replaceAll(`${EXAMPLE_PREFIX}-`, "MIA-")) as WorkbookData;
    mine.meta.functionalCurrency = "ARS";
    // The template leaves the other side of the opening balance for whoever fills it in.
    const opening = mine.accounts.find((a) => a.systemKey === SYSTEM_KEYS.openingBalances)!;
    mine.journal.push({ at: { sheet: "Journal", row: 90 }, accountKey: opening.key, currency: "ARS", native: "-1000", functional: "-1000" });
    const { deps } = testWorld();
    expect(await previewImport(deps, { actor: OWNER, data: mine, fileHash: FILE_HASH, name: "Template" })).toMatchObject({ ok: true, issues: [] });
  });

  it("numbers the rows of each sheet from 2", () => {
    const template = buildTemplate();
    for (const rows of [template.currencies, template.accounts, template.categories, template.rates, template.operations, template.journal]) {
      expect(rows.map((r) => r.at.row)).toEqual(rows.map((_, i) => i + 2));
    }
  });
});
