import { describe, expect, it } from "vitest";
import { SYSTEM_ACCOUNT_SPECS, SYSTEM_KEYS, fxClearingKey } from "@/server/application/system-keys";
import { CHOICES, META_LABELS, SHEETS, SHEET_NAMES, WORKBOOK_SCHEMA_VERSION, columnLabel, escapeCell, sheetLabel, subtypeCode, subtypeLabel, systemKeyOf, systemLabel, unescapeCell, valueLabel } from "@/server/application/workbook/schema";

describe("the format", () => {
  it("is version 3 with a stable sheet and column order", () => {
    expect(WORKBOOK_SCHEMA_VERSION).toBe(3);
    expect(SHEET_NAMES.map((name) => [name, SHEETS[name].columns])).toEqual([
      ["Meta", ["Field", "Value"]],
      ["Currencies", ["Code", "Kind", "Scale"]],
      ["Accounts", ["Key", "Parent", "Name", "Kind", "Subtype", "Currency", "OpenedAt", "Status", "System"]],
      ["Categories", ["Key", "Type", "Name", "Icon", "Colour", "Status"]],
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
          "Category",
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

describe("the names the file shows", () => {
  it("are Spanish for every sheet and column", () => {
    expect(SHEET_NAMES.map((name) => [sheetLabel(name), SHEETS[name].columns.map(columnLabel)])).toEqual([
      ["Información", ["Campo", "Valor"]],
      ["Monedas", ["Código", "Tipo", "Decimales"]],
      ["Cuentas", ["Clave", "Cuenta superior", "Nombre", "Tipo", "Subtipo", "Moneda", "Fecha de apertura", "Estado", "Sistema"]],
      ["Categorías", ["Clave", "Tipo", "Nombre", "Icono", "Color", "Estado"]],
      ["Tipos de cambio", ["Clave", "Moneda base", "Moneda cotizada", "Cotización", "Fecha", "Fuente", "Origen", "Reemplaza"]],
      [
        "Operaciones",
        ["Clave", "Tipo", "Fecha", "Descripción", "Referencia externa", "Comprobante", "Anula", "Reemplaza", "Versión de reglas", "Datos", "Categoría", "Registro original", "Autor original", "Orden de lotes", "Resumen"],
      ],
      ["Etiquetas", ["Clave", "Nombre"]],
      ["Control", ["Clave de cuenta", "Moneda", "Saldo en su moneda", "Saldo en moneda funcional"]],
      ["Instrucciones", ["Instrucciones"]],
    ]);
  });

  it("are Spanish for every value of a dropdown", () => {
    const shown = Object.fromEntries(Object.entries(CHOICES).map(([sheet, columns]) => [sheet, Object.values(columns).map((values: readonly string[]) => values.map(valueLabel))]));
    expect(shown).toEqual({
      Currencies: [["Fiduciaria", "Cripto"]],
      Accounts: [["Activo", "Pasivo", "Capital", "Ingreso", "Gasto"], ["Abierta", "Cerrada"]],
      Categories: [
        ["Gasto", "Ingreso", "Transferencia", "Conversión"],
        ["Comida", "Transporte", "Servicios", "Salud", "Hogar", "Ocio", "Sueldo", "Ingreso", "Transferencia", "Otros"],
        ["Naranja", "Celeste", "Ámbar", "Rosa", "Violeta", "Fucsia", "Esmeralda", "Turquesa", "Gris"],
        ["Activa", "Eliminada"],
      ],
      Rates: [["Manual", "Importado", "Automático"]],
      Operations: [["Saldo inicial", "Ingreso", "Gasto", "Transferencia", "Conversión", "Ajuste", "Anulación"]],
    });
  });

  it("are Spanish for every system account, and lead back to the stored key", () => {
    const keys = [...SYSTEM_ACCOUNT_SPECS.map((spec) => spec.key), fxClearingKey("ARS")];
    expect(keys.map(systemLabel)).toEqual([
      "Saldos iniciales",
      "Ganancia por diferencia de cambio",
      "Pérdida por diferencia de cambio",
      "Redondeo",
      "Diferencia sin conciliar",
      "Gastos",
      "Ingresos",
      "Cambio de moneda ARS",
    ]);
    expect(keys.map((key) => systemKeyOf(systemLabel(key)))).toEqual(keys);
    // Anything else is left for the import to refuse.
    expect([systemKeyOf("MINE"), systemLabel("MINE")]).toEqual(["MINE", "MINE"]);
  });

  it("are Spanish for the accounts that carry labelled spending and income", () => {
    const keys = [SYSTEM_KEYS.expenses, SYSTEM_KEYS.income];
    expect(keys.map(systemLabel)).toEqual(["Gastos", "Ingresos"]);
    expect(keys.map((key) => systemKeyOf(systemLabel(key)))).toEqual(keys);
  });

  it("are Spanish for the fields of the Meta sheet", () => {
    expect(Object.entries(META_LABELS)).toEqual([
      ["SchemaVersion", "Versión de formato"],
      ["ExportCode", "Código de exportación"],
      ["FunctionalCurrency", "Moneda funcional"],
      ["RuleVersion", "Versión de reglas"],
      ["ExportedAt", "Fecha de exportación"],
      ["AuditHeadSeq", "Último registro de auditoría"],
      ["AuditHeadHash", "Huella de auditoría"],
    ]);
  });

  it.each([
    ["BANK", "Banco"],
    ["CASH", "Efectivo"],
    ["WALLET", "Billetera"],
    ["EXCHANGE", "Exchange"],
    ["CRYPTO_WALLET", "Billetera cripto"],
    ["INVESTMENT", "Inversión"],
    ["RECEIVABLE", "A cobrar"],
    ["PAYABLE", "A pagar"],
    ["CUSTOM", "Otro"],
    ["SYSTEM", "Sistema"],
  ])("write the subtype %s as %j and read it back", (code, label) => {
    expect(subtypeLabel(code)).toBe(label);
    expect(subtypeCode(label)).toBe(code);
  });

  it("leave a subtype without a name as it is", () => {
    for (const text of ["FOOD", "constructor", "toString"]) {
      expect(subtypeLabel(text)).toBe(text);
      expect(subtypeCode(text)).toBe(text);
    }
    expect(columnLabel("constructor")).toBe("constructor");
  });
});

describe("escapeCell and unescapeCell", () => {
  it.each([
    ["=1+1", "'=1+1"],
    ["+1", "'+1"],
    ["-A1", "'-A1"],
    ["-1+1", "'-1+1"],
    ["-", "'-"],
    ["-1.", "'-1."],
    ["-1\n", "'-1\n"],
    ["'-1", "''-1"],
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

  it.each(["-1", "-100000", "-2500.5", "-0.000000000000000001"])("leaves the negative number %s as it is, since it cannot be a formula", (number) => {
    expect(escapeCell(number)).toBe(number);
    expect(unescapeCell(number)).toBe(number);
  });

  it("leaves a cell somebody typed without the escape alone", () => {
    expect(unescapeCell("-1200")).toBe("-1200");
  });

  it("still reads a negative number that an older file stored escaped", () => {
    expect(unescapeCell("'-1200")).toBe("-1200");
  });

  it("never lets a stored cell start with a formula trigger, negative numbers aside", () => {
    for (const text of ["=1", "+1", "-A1", "@a", "\t", "\r", "'=1"]) expect(escapeCell(text)).toMatch(/^'/);
  });
});
