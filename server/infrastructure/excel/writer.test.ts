import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { buildTemplate } from "@/server/application/use-cases/build-template";
import { WorkbookError } from "@/server/application/workbook/errors";
import { SHEETS, SHEET_NAMES, type SheetName } from "@/server/application/workbook/schema";
import { sampleWorkbook } from "@/server/application/testing/workbook";
import { MAX_ROWS_PER_SHEET } from "@/server/infrastructure/excel/limits";
import { writeWorkbook } from "@/server/infrastructure/excel/writer";

type Validation = { type: string; formulae: string[] };

async function reopen(bytes: Uint8Array): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as never);
  return workbook;
}
/** The validation on a data cell, found by header name. */
function validationOf(workbook: ExcelJS.Workbook, sheet: SheetName, column: string, row = 2): Validation | undefined {
  const cell = workbook.getWorksheet(sheet)!.getRow(row).getCell(SHEETS[sheet].columns.indexOf(column) + 1);
  return cell.dataValidation as Validation | undefined;
}
const valueOf = (workbook: ExcelJS.Workbook, sheet: SheetName, column: string, row: number) =>
  workbook.getWorksheet(sheet)!.getRow(row).getCell(SHEETS[sheet].columns.indexOf(column) + 1).value;

describe("writeWorkbook", () => {
  let bytes: Uint8Array;
  let workbook: ExcelJS.Workbook;
  beforeAll(async () => {
    bytes = await writeWorkbook(sampleWorkbook());
    workbook = await reopen(bytes);
  });

  it("writes every sheet with its header row, frozen", () => {
    expect(workbook.worksheets.map((s) => s.name)).toEqual([...SHEET_NAMES]);
    for (const sheet of workbook.worksheets) {
      expect((sheet.getRow(1).values as unknown[]).slice(1)).toEqual(SHEETS[sheet.name as SheetName].columns);
      expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    }
  });

  it("stores every cell as text, amounts and rates digit for digit", () => {
    for (const sheet of workbook.worksheets) {
      sheet.eachRow((row) => row.eachCell((cell) => expect(typeof cell.value, `${sheet.name}!${cell.address}`).toBe("string")));
    }
    expect(valueOf(workbook, "Rates", "Rate", 2)).toBe("3000000.123456789012345678");
    expect(valueOf(workbook, "Rates", "Rate", 3)).toBe("0.1");
    expect(valueOf(workbook, "Journal", "Functional", 3)).toBe("12345678901234567890.12");
  });

  it("formats whole columns as text, so what somebody types stays text", () => {
    expect(workbook.getWorksheet("Rates")!.getColumn(4).numFmt).toBe("@");
  });

  it("stores text that starts like a formula escaped, never as a formula", () => {
    expect(valueOf(workbook, "Operations", "Description", 2)).toBe('\'=HYPERLINK("http://evil.example","click")');
    expect(valueOf(workbook, "Operations", "ExternalRef", 2)).toBe("'-7");
    expect(valueOf(workbook, "Categories", "Name", 2)).toBe("'+Food");
    expect(valueOf(workbook, "Journal", "Native", 2)).toBe("'-0.000000000000000001");
  });

  it("keeps characters XML cannot hold and text that looks like an XML escape", () => {
    expect(valueOf(workbook, "Operations", "EvidenceRef", 2)).toBe("line one\r\nline two\ttab \u0007 _x0041_ _x0042\u0001");
    expect(valueOf(workbook, "Accounts", "Name", 3)).toBe(' Wallet <&> "x" ');
  });

  it("offers dropdowns in an export too", () => {
    expect(validationOf(workbook, "Accounts", "Kind")).toMatchObject({ type: "list", formulae: ['"ASSET,LIABILITY,EQUITY"'] });
    expect(validationOf(workbook, "Accounts", "Currency")).toMatchObject({ type: "list", formulae: ["Currencies!$A$2:$A$3"] });
  });

  it("contains no macro, external link, hyperlink or formula", () => {
    const text = Buffer.from(bytes).toString("latin1");
    expect(text).not.toMatch(/vbaProject|externalLink|\.bin/);
    for (const sheet of workbook.worksheets) sheet.eachRow((row) => row.eachCell((cell) => expect([cell.formula, cell.hyperlink]).toEqual([undefined, undefined])));
  });

  it("says on the Instructions sheet that the file is a copy and not a backup", () => {
    const lines: string[] = [];
    workbook.getWorksheet("Instructions")!.eachRow((row) => lines.push(String(row.getCell(1).value)));
    expect(lines.join("\n")).toMatch(/copy, not a backup/);
    expect(lines.join("\n")).toMatch(/corruption, not authenticity/);
  });

  it("refuses to write what the reader would refuse to read", async () => {
    const data = sampleWorkbook();
    const long = { ...data, operations: [{ ...data.operations[0]!, payload: { note: "x".repeat(40_000) } }] };
    await expect(writeWorkbook(long)).rejects.toMatchObject({ code: "WORKBOOK_INVALID", issues: [{ sheet: "Operations", row: 2, column: "Payload" }] });

    const many = { ...data, journal: Array.from({ length: MAX_ROWS_PER_SHEET + 1 }, () => data.journal[0]!) };
    await expect(writeWorkbook(many)).rejects.toBeInstanceOf(WorkbookError);

    const heavy = { ...data, operations: Array.from({ length: 600 }, () => ({ ...data.operations[0]!, payload: { note: "x".repeat(30_000) } })) };
    await expect(writeWorkbook(heavy)).rejects.toMatchObject({ issues: [{ sheet: "Operations", column: "Payload", message: expect.stringMatching(/16 MiB/) }] });
    const wordy = { ...data, rates: Array.from({ length: 2_200 }, () => ({ ...data.rates[0]!, source: "x".repeat(32_000) })) };
    await expect(writeWorkbook(wordy)).rejects.toMatchObject({ issues: [{ sheet: "File", message: expect.stringMatching(/too much text/) }] });
  });
});

describe("the template", () => {
  it("opens on the instructions and has dropdowns down to the last allowed row", async () => {
    const workbook = await reopen(await writeWorkbook(buildTemplate(), { template: true }));
    expect(workbook.worksheets[0]!.name).toBe("Instructions");
    for (const row of [2, MAX_ROWS_PER_SHEET + 1]) {
      expect(validationOf(workbook, "Accounts", "Kind", row)?.formulae).toEqual(['"ASSET,LIABILITY,EQUITY"']);
      expect(validationOf(workbook, "Categories", "Kind", row)?.formulae).toEqual(['"INCOME,EXPENSE"']);
      expect(validationOf(workbook, "Accounts", "Status", row)?.formulae).toEqual(['"OPEN,CLOSED"']);
      expect(validationOf(workbook, "Operations", "Type", row)?.formulae).toEqual(['"OPENING_BALANCE,INCOME,EXPENSE,TRANSFER,CONVERSION,ADJUSTMENT,REVERSAL"']);
      expect(validationOf(workbook, "Rates", "SourceType", row)?.formulae).toEqual(['"MANUAL,IMPORTED,API"']);
    }
    expect(validationOf(workbook, "Rates", "Base")?.formulae).toEqual(["Currencies!$A$2:$A$20001"]);
  }, 30_000);
});
