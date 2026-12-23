import { describe, expect, it } from "vitest";
import { SHEETS, SHEET_NAMES, WORKBOOK_SCHEMA_VERSION, escapeCell, unescapeCell } from "@/server/application/workbook/schema";

describe("the format", () => {
  it("is version 1 with a stable sheet and column order", () => {
    expect(WORKBOOK_SCHEMA_VERSION).toBe(1);
    expect(SHEET_NAMES.map((name) => [name, SHEETS[name].columns])).toEqual([
      ["Meta", ["Field", "Value"]],
      ["Currencies", ["Code", "Kind", "Scale"]],
      ["Accounts", ["Key", "Parent", "Name", "Kind", "Subtype", "Currency", "OpenedAt", "Status", "System"]],
      ["Categories", ["Key", "Parent", "Name", "Kind", "Subtype", "Currency", "OpenedAt", "Status", "System"]],
      ["Rates", ["Key", "Base", "Quote", "Rate", "EffectiveAt", "Source", "SourceType", "Supersedes"]],
      [
        "Operations",
        [
          "Key",
          "Type",
          "EffectiveAt",
          "Description",
          "ExternalRef",
          "EvidenceRef",
          "Reverses",
          "Supersedes",
          "RuleVersion",
          "Payload",
          "OriginalRecordedAt",
          "OriginalCreatedBy",
          "LotOrder",
          "Summary",
        ],
      ],
      ["Tags", ["Key", "Name"]],
      ["Journal", ["AccountKey", "Currency", "Native", "Functional"]],
      ["Instructions", ["Instructions"]],
    ]);
  });
});

describe("escapeCell and unescapeCell", () => {
  it.each([
    ["=1+1", "'=1+1"],
    ["+1", "'+1"],
    ["-1", "'-1"],
    ["@a", "'@a"],
    ["\t=1", "'\t=1"],
    ["\r=1", "'\r=1"],
    ["'=1", "''=1"],
    ["''-1", "'''-1"],
    ["", ""],
    ["'", "'"],
    ["'tis plain", "'tis plain"],
    ["1200.50", "1200.50"],
    ["a=b", "a=b"],
    ["\n=1", "\n=1"],
  ])("escapes %j as %j and gets it back", (text, stored) => {
    expect(escapeCell(text)).toBe(stored);
    expect(unescapeCell(stored)).toBe(text);
  });

  it("leaves a cell somebody typed without the escape alone", () => {
    expect(unescapeCell("-1200")).toBe("-1200");
  });

  it("never lets a stored cell start with a formula trigger", () => {
    for (const text of ["=1", "+1", "-1", "@a", "\t", "\r", "'=1"]) expect(escapeCell(text)).toMatch(/^'/);
  });
});
