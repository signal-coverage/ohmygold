import { describe, expect, it } from "vitest";
import { buildTemplate } from "@/server/application/use-cases/build-template";
import { INSTRUCTIONS } from "@/server/application/workbook/instructions";
import { SHEET_NAMES, sheetLabel } from "@/server/application/workbook/schema";

describe("the instructions in every workbook", () => {
  it.each([/bloqueo de período/, /saldos declarados/, /demás miembros y sus roles/, /historial de auditoría/, /etiquetas/])("say that the file leaves out %s", (what) => {
    expect(INSTRUCTIONS.find((line) => line.startsWith("No están en este archivo:"))).toMatch(what);
  });

  it("mention no rate, nor any setting the application no longer has", () => {
    expect(INSTRUCTIONS.join("\n")).not.toMatch(/tipos? de cambio|cotizaci|rateOverrides|moneda de visualización/i);
  });

  it("mention no converted value, functional currency or order of lots", () => {
    expect(INSTRUCTIONS.join("\n")).not.toMatch(/funcional|lotes|PEPS/i);
  });

  it("say that inside the file the point is the decimal separator and nothing groups thousands", () => {
    expect(INSTRUCTIONS.join("\n")).toMatch(/1200\.50.*punto decimal.*sin separador de miles/);
  });

  it("call every sheet by the name its tab shows", () => {
    const text = INSTRUCTIONS.join("\n");
    for (const sheet of SHEET_NAMES.filter((name) => name !== "Instructions")) expect(text).toContain(sheetLabel(sheet));
    expect(INSTRUCTIONS).toContain("Hojas");
  });

  it("leave no English name of the format outside the JSON of the Datos column", () => {
    expect(INSTRUCTIONS.join("\n")).not.toMatch(/\b(Sheets|Meta|Currencies|Accounts|Categories|Rates|Operations|Tags|Journal|Key|Payload|System|Currency|FunctionalCurrency|Quote|Base|Supersedes|Reverses|Type|REVERSAL|LotOrder|Summary|Native|Functional|EXAMPLE|ASSET|LIABILITY|EQUITY|INCOME|EXPENSE|Category|Icon|Colour|ACTIVE|DELETED)\b/);
  });

  const lineFor = (sheet: string) => INSTRUCTIONS.find((line) => line.startsWith(`${sheet}:`));

  it("put every kind of account on the accounts sheet, and keep categories apart from them", () => {
    expect(lineFor("Cuentas")).toMatch(/Activo, Pasivo, Capital, Ingreso y Gasto/);
    expect(lineFor("Categorías")).toMatch(/no son cuentas/i);
    expect(lineFor("Operaciones")).toMatch(/Categoría es obligatoria en un gasto, un ingreso, una transferencia y una conversión/);
  });

  it("say which account the template's example total on spending is of, with the keys the template has", () => {
    const template = buildTemplate();
    const spending = template.accounts.find((a) => a.systemKey === "EXPENSES")!;
    const total = template.journal.find((row) => row.accountKey.endsWith(`-${spending.key}`))!;
    expect([total.accountKey, spending.name, spending.key]).toEqual(["EJEMPLO-CTA-3", "Gastos", "CTA-3"]);
    expect(lineFor("Control")).toContain(`la fila de ejemplo ${total.accountKey} es el total de la cuenta ${spending.name}, cuya clave es ${spending.key}`);
  });

  it("tell the user to set the period lock again", () => {
    expect(INSTRUCTIONS.join("\n")).toMatch(/vuelva a definir el bloqueo de período/i);
  });
});
