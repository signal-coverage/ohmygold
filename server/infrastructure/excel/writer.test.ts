import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { buildTemplate } from "@/server/application/use-cases/build-template";
import { WorkbookError } from "@/server/application/workbook/errors";
import { SHEETS, SHEET_NAMES, columnLabel, sheetLabel, type SheetName } from "@/server/application/workbook/schema";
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
  const cell = workbook.getWorksheet(sheetLabel(sheet))!.getRow(row).getCell(SHEETS[sheet].columns.indexOf(column) + 1);
  return cell.dataValidation as Validation | undefined;
}
const valueOf = (workbook: ExcelJS.Workbook, sheet: SheetName, column: string, row: number) =>
  workbook.getWorksheet(sheetLabel(sheet))!.getRow(row).getCell(SHEETS[sheet].columns.indexOf(column) + 1).value;

describe("writeWorkbook", () => {
  let bytes: Uint8Array;
  let workbook: ExcelJS.Workbook;
  beforeAll(async () => {
    bytes = await writeWorkbook(sampleWorkbook());
    workbook = await reopen(bytes);
  });

  it("writes every sheet with its header row, frozen", () => {
    expect(workbook.worksheets.map((s) => s.name)).toEqual(SHEET_NAMES.map(sheetLabel));
    for (const [i, sheet] of workbook.worksheets.entries()) {
      expect((sheet.getRow(1).values as unknown[]).slice(1)).toEqual(SHEETS[SHEET_NAMES[i]!].columns.map(columnLabel));
      expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    }
  });

  it("writes every word of the format in Spanish", () => {
    expect(valueOf(workbook, "Meta", "Field", 4)).toBe("Moneda funcional");
    expect(valueOf(workbook, "Currencies", "Kind", 2)).toBe("Fiduciaria");
    expect(valueOf(workbook, "Accounts", "Kind", 2)).toBe("Capital");
    expect(valueOf(workbook, "Accounts", "Subtype", 2)).toBe("Sistema");
    expect(valueOf(workbook, "Accounts", "Subtype", 3)).toBe("Billetera");
    expect(valueOf(workbook, "Accounts", "Status", 4)).toBe("Cerrada");
    expect(valueOf(workbook, "Rates", "SourceType", 3)).toBe("Importado");
    expect(valueOf(workbook, "Operations", "Type", 3)).toBe("Anulación");
    expect(valueOf(workbook, "Accounts", "System", 2)).toBe("Saldos iniciales");
  });

  it("writes the categories and names each movement's", () => {
    expect([1, 2, 3, 4, 5, 6].map((column) => workbook.getWorksheet("Categorías")!.getRow(3).getCell(column).value)).toEqual(["CAT-2", "Transferencia", "Old", "Otros", "Gris", "Eliminada"]);
    expect(valueOf(workbook, "Operations", "Category", 2)).toBe("CAT-1");
    expect(validationOf(workbook, "Categories", "Status")).toMatchObject({ type: "list", formulae: ['"Activa,Eliminada"'], errorTitle: "Estado" });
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
    expect(workbook.getWorksheet("Tipos de cambio")!.getColumn(4).numFmt).toBe("@");
  });

  it("stores text that starts like a formula escaped, never as a formula", () => {
    expect(valueOf(workbook, "Operations", "Description", 2)).toBe('\'=HYPERLINK("http://evil.example","click")');
    expect(valueOf(workbook, "Categories", "Name", 2)).toBe("'+Food");
  });

  it("writes a negative number as a person reads it, still as text", () => {
    expect(valueOf(workbook, "Operations", "ExternalRef", 2)).toBe("-7");
    expect(valueOf(workbook, "Journal", "Native", 2)).toBe("-0.000000000000000001");
  });

  it("keeps characters XML cannot hold and text that looks like an XML escape", () => {
    expect(valueOf(workbook, "Operations", "EvidenceRef", 2)).toBe("line one\r\nline two\ttab \u0007 _x0041_ _x0042\u0001");
    expect(valueOf(workbook, "Accounts", "Name", 3)).toBe(' Wallet <&> "x" ');
  });

  it("offers dropdowns in an export too", () => {
    expect(validationOf(workbook, "Accounts", "Kind")).toMatchObject({ type: "list", formulae: ['"Activo,Pasivo,Capital,Ingreso,Gasto"'], errorTitle: "Tipo" });
    expect(validationOf(workbook, "Accounts", "Currency")).toMatchObject({ type: "list", formulae: ["Monedas!$A$2:$A$3"] });
  });

  it("contains no macro, external link, hyperlink or formula", () => {
    const text = Buffer.from(bytes).toString("latin1");
    expect(text).not.toMatch(/vbaProject|externalLink|\.bin/);
    for (const sheet of workbook.worksheets) sheet.eachRow((row) => row.eachCell((cell) => expect([cell.formula, cell.hyperlink]).toEqual([undefined, undefined])));
  });

  it("says on the Instructions sheet that the file is a copy and not a backup", () => {
    const lines: string[] = [];
    workbook.getWorksheet("Instrucciones")!.eachRow((row) => lines.push(String(row.getCell(1).value)));
    expect(lines.join("\n")).toMatch(/copia, no un respaldo/);
    expect(lines.join("\n")).toMatch(/daños, no autenticidad/);
  });

  it("refuses to write what the reader would refuse to read", async () => {
    const data = sampleWorkbook();
    const long = { ...data, operations: [{ ...data.operations[0]!, payload: { note: "x".repeat(40_000) } }] };
    await expect(writeWorkbook(long)).rejects.toMatchObject({ code: "WORKBOOK_INVALID", issues: [{ sheet: "Operaciones", row: 2, column: "Datos" }] });

    const many = { ...data, journal: Array.from({ length: MAX_ROWS_PER_SHEET + 1 }, () => data.journal[0]!) };
    await expect(writeWorkbook(many)).rejects.toBeInstanceOf(WorkbookError);

    const heavy = { ...data, operations: Array.from({ length: 600 }, () => ({ ...data.operations[0]!, payload: { note: "x".repeat(30_000) } })) };
    await expect(writeWorkbook(heavy)).rejects.toMatchObject({ issues: [{ sheet: "Operaciones", column: "Datos", message: expect.stringMatching(/16 MiB/) }] });
    const wordy = { ...data, rates: Array.from({ length: 2_200 }, () => ({ ...data.rates[0]!, source: "x".repeat(32_000) })) };
    await expect(writeWorkbook(wordy)).rejects.toMatchObject({ issues: [{ sheet: "Archivo", message: expect.stringMatching(/demasiado texto/) }] });
  });
});

describe("the template", () => {
  it("opens on the instructions and has dropdowns down to the last allowed row", async () => {
    const workbook = await reopen(await writeWorkbook(buildTemplate(), { template: true }));
    expect(workbook.worksheets[0]!.name).toBe("Instrucciones");
    for (const row of [2, MAX_ROWS_PER_SHEET + 1]) {
      expect(validationOf(workbook, "Accounts", "Kind", row)?.formulae).toEqual(['"Activo,Pasivo,Capital,Ingreso,Gasto"']);
      expect(validationOf(workbook, "Categories", "Type", row)?.formulae).toEqual(['"Gasto,Ingreso,Transferencia,Conversión"']);
      expect(validationOf(workbook, "Categories", "Icon", row)?.formulae).toEqual(['"Comida,Transporte,Servicios,Salud,Hogar,Ocio,Sueldo,Ingreso,Transferencia,Otros"']);
      expect(validationOf(workbook, "Categories", "Colour", row)?.formulae).toEqual(['"Naranja,Celeste,Ámbar,Rosa,Violeta,Fucsia,Esmeralda,Turquesa,Gris"']);
      expect(validationOf(workbook, "Accounts", "Status", row)?.formulae).toEqual(['"Abierta,Cerrada"']);
      expect(validationOf(workbook, "Operations", "Type", row)?.formulae).toEqual(['"Saldo inicial,Ingreso,Gasto,Transferencia,Conversión,Ajuste,Anulación"']);
      expect(validationOf(workbook, "Rates", "SourceType", row)?.formulae).toEqual(['"Manual,Importado,Automático"']);
    }
    expect(validationOf(workbook, "Rates", "Base")?.formulae).toEqual(["Monedas!$A$2:$A$20001"]);
  }, 30_000);
});
