import type { WorkbookIssue } from "@/server/application/workbook/errors";
import type { WorkbookData } from "@/server/application/workbook/model";
import { SHEETS, SHEET_NAMES, columnLabel, sheetLabel } from "@/server/application/workbook/schema";
import { RULE_VERSION } from "@/server/domain";

/**
 * An issue with the names the file shows turned back into the code's ids, so a test can say where it is in the same
 * terms as the data it damaged. Names the format does not have stay as they are.
 */
export function inCodeNames(issue: WorkbookIssue): WorkbookIssue {
  const sheet = SHEET_NAMES.find((name) => sheetLabel(name) === issue.sheet);
  if (sheet === undefined) return issue;
  const column = SHEETS[sheet].columns.find((name) => columnLabel(name) === issue.column) ?? issue.column;
  return { ...issue, sheet, ...(column !== undefined && { column }) };
}

/** A small workbook for the writer's and reader's tests: every sheet has rows and the texts are awkward on purpose. */
export function sampleWorkbook(): WorkbookData {
  return {
    meta: {
      schemaVersion: 3,
      exportCode: "7d3a7a0e-6a55-4a0b-9f0b-0d8f4a4f6a10",
      functionalCurrency: "ARS",
      ruleVersion: RULE_VERSION,
      exportedAt: "2026-03-11T15:00:00.000Z",
      auditHead: { seq: 12, hash: "ab".repeat(32) },
    },
    currencies: [
      { at: { sheet: "Currencies", row: 2 }, code: "ARS", kind: "FIAT", scale: 2 },
      { at: { sheet: "Currencies", row: 3 }, code: "ETH", kind: "CRYPTO", scale: 18 },
    ],
    accounts: [
      { at: { sheet: "Accounts", row: 2 }, key: "ACC-1", name: "Opening Balances", kind: "EQUITY", subtype: "SYSTEM", openedAt: "1900-01-01", status: "OPEN", systemKey: "OPENING_BALANCES" },
      { at: { sheet: "Accounts", row: 3 }, key: "ACC-2", name: " Wallet <&> \"x\" ", kind: "ASSET", subtype: "WALLET", currency: "ETH", openedAt: "2026-01-01", status: "OPEN" },
      { at: { sheet: "Accounts", row: 4 }, key: "ACC-3", parent: "ACC-2", name: "'tis 家計 🪙", kind: "ASSET", subtype: "WALLET", currency: "ETH", openedAt: "2026-01-01", status: "CLOSED" },
      { at: { sheet: "Accounts", row: 5 }, key: "ACC-4", name: "Gastos", kind: "EXPENSE", subtype: "SYSTEM", openedAt: "1900-01-01", status: "OPEN", systemKey: "EXPENSES" },
    ],
    categories: [
      { at: { sheet: "Categories", row: 2 }, key: "CAT-1", type: "EXPENSE", name: "+Food", icon: "food", colour: "orange", status: "ACTIVE" },
      { at: { sheet: "Categories", row: 3 }, key: "CAT-2", type: "TRANSFER", name: "Old", icon: "other", colour: "neutral", status: "DELETED" },
    ],
    rates: [
      { at: { sheet: "Rates", row: 2 }, key: "RATE-1", base: "ETH", quote: "ARS", rate: "3000000.123456789012345678", effectiveAt: "2026-03-09T00:00:00.000Z", source: "MANUAL", sourceType: "MANUAL" },
      { at: { sheet: "Rates", row: 3 }, key: "RATE-2", base: "ETH", quote: "ARS", rate: "0.1", effectiveAt: "2026-03-09T00:00:00.000Z", source: "@blue", sourceType: "IMPORTED", supersedes: "RATE-1" },
    ],
    operations: [
      {
        at: { sheet: "Operations", row: 2 },
        key: "OP-1",
        type: "EXPENSE",
        effectiveAt: "2026-03-10T12:00:00.000Z",
        description: '=HYPERLINK("http://evil.example","click")',
        externalRef: "-7",
        evidenceRef: "line one\r\nline two\ttab \u0007 _x0041_ _x0042\u0001",
        ruleVersion: RULE_VERSION,
        payload: { type: "EXPENSE", assetAccountId: "ACC-2", lines: [{ accountId: "ACC-4", amount: { currency: "ETH", amount: "0.000000000000000001" } }] },
        originalRecordedAt: "2026-03-10T15:00:00.000Z",
        originalCreatedBy: "u1",
        category: "CAT-1",
        lotOrder: [2, 1],
        summary: "+Food 0.000000000000000001 ETH",
      },
      {
        at: { sheet: "Operations", row: 3 },
        key: "OP-2",
        type: "REVERSAL",
        effectiveAt: "2026-03-11T12:00:00.000Z",
        description: "'=already escaped",
        reverses: "OP-1",
        ruleVersion: RULE_VERSION,
        payload: { type: "REVERSAL", reversesOperationId: "OP-1", reason: "'=already escaped", effectiveAt: "2026-03-11T12:00:00.000Z" },
      },
    ],
    journal: [
      { at: { sheet: "Journal", row: 2 }, accountKey: "ACC-2", currency: "ETH", native: "-0.000000000000000001", functional: "-12345678901234567890.12" },
      { at: { sheet: "Journal", row: 3 }, accountKey: "ACC-4", currency: "ETH", native: "0.000000000000000001", functional: "12345678901234567890.12" },
    ],
  };
}
