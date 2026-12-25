import { beforeAll, describe, expect, it } from "vitest";
import { SYSTEM_CURRENCIES } from "@/server/application/system-currencies";
import { setupRichLedger } from "@/server/application/testing/rich-ledger";
import type { CategoryRow, OperationRow, WorkbookData } from "@/server/application/workbook/model";
import { planImport } from "@/server/application/workbook/plan-import";

let exported: WorkbookData;
beforeAll(async () => {
  exported = (await setupRichLedger()).data;
});

/** What planning finds after `change` damaged a copy of the export. */
function plannedAfter<T>(change: (data: WorkbookData) => T) {
  const data = structuredClone(exported);
  const damaged = change(data);
  return { ...planImport(data, SYSTEM_CURRENCIES), damaged };
}

const category = (data: WorkbookData, name: string): CategoryRow => data.categories.find((c) => c.name === name)!;
const operation = (data: WorkbookData, type: OperationRow["type"]): OperationRow => data.operations.find((o) => o.type === type)!;

describe("planImport, on a value a payload states", () => {
  it.each([
    ["rateOverrides", "INCOME", [{ base: "USDC", quote: "ARS", rate: "1200", reason: "x" }]],
    ["cost", "OPENING_BALANCE", { kind: "ASSUMED_AT_MARKET" }],
    ["executedFunctional", "CONVERSION", { currency: "ARS", amount: "1250000" }],
  ] as const)("refuses %s at its row: a payload holds only amounts", (key, type, value) => {
    const { plan, issues, damaged } = plannedAfter((data) => {
      const row = operation(data, type);
      row.payload[key] = value;
      return row.at.row;
    });
    expect(plan).toBeUndefined();
    expect(issues).toEqual([{ sheet: "Operaciones", row: damaged, column: expect.any(String), message: expect.stringContaining(key) }]);
  });
});

describe("planImport, on categories", () => {
  it("takes the categories and labels of an export", () => {
    const { plan, issues } = plannedAfter(() => undefined);
    expect(issues).toEqual([]);
    expect(plan!.categories).toEqual(exported.categories);
  });

  it.each([
    ["EXPENSE", "Gasto"],
    ["INCOME", "Ingreso"],
    ["TRANSFER", "Transferencia"],
    ["CONVERSION", "Conversión"],
  ] as const)("reports a movement without category (%s)", (type, shown) => {
    const { plan, issues, damaged } = plannedAfter((data) => {
      const row = operation(data, type);
      delete row.category;
      return row.at.row;
    });
    expect(plan).toBeUndefined();
    expect(issues).toEqual([{ sheet: "Operaciones", row: damaged, column: "Categoría", message: `es obligatoria en una operación de tipo ${shown}: escriba la clave de una fila de Categorías` }]);
  });

  it("reports an unknown category key at its row", () => {
    const { issues, damaged } = plannedAfter((data) => {
      const row = operation(data, "INCOME");
      row.category = "CAT-99";
      return row.at.row;
    });
    expect(issues).toEqual([{ sheet: "Operaciones", row: damaged, column: "Categoría", message: 'ninguna fila de Categorías tiene la clave "CAT-99"' }]);
  });

  it("reports a category of another type", () => {
    const { issues, damaged } = plannedAfter((data) => {
      const row = operation(data, "EXPENSE");
      row.category = category(data, "Sueldo").key;
      return row;
    });
    expect(issues).toEqual([{ sheet: "Operaciones", row: damaged.at.row, column: "Categoría", message: `"${damaged.category}" es una categoría de tipo Ingreso; este movimiento es de tipo Gasto` }]);
  });

  it("reports a category on a movement that takes none", () => {
    const { issues, damaged } = plannedAfter((data) => {
      const row = operation(data, "OPENING_BALANCE");
      row.category = category(data, "Comida").key;
      return row.at.row;
    });
    expect(issues).toEqual([{ sheet: "Operaciones", row: damaged, column: "Categoría", message: expect.stringMatching(/Saldo inicial no lleva categoría/) }]);
  });

  it("reports a category on a reversal, which takes its original's", () => {
    const { issues, damaged } = plannedAfter((data) => {
      const row = operation(data, "REVERSAL");
      row.category = category(data, "Comida").key;
      return row.at.row;
    });
    expect(issues).toEqual([{ sheet: "Operaciones", row: damaged, column: "Categoría", message: "debe quedar vacío en una Anulación" }]);
  });

  it("reports a repeated active name of one type, ignoring case and extra spaces", () => {
    const { issues, damaged } = plannedAfter((data) => {
      const first = category(data, "Comida");
      const row: CategoryRow = { ...first, at: { sheet: "Categories", row: 90 }, key: "CAT-90", name: "  COMIDA " };
      data.categories.push(row);
      return first.at.row;
    });
    expect(issues).toEqual([{ sheet: "Categorías", row: 90, column: "Nombre", message: `ya hay una categoría activa de tipo Gasto con este nombre en Categorías fila ${damaged}` }]);
  });

  it("takes the name of a deleted category again, and the same name in another list", () => {
    const { issues } = plannedAfter((data) => {
      const at = { sheet: "Categories" as const, row: 90 };
      data.categories.push({ ...category(data, "Viajes"), at, key: "CAT-90", status: "ACTIVE" });
      data.categories.push({ ...category(data, "Comida"), at, key: "CAT-91", type: "INCOME" });
    });
    expect(issues).toEqual([]);
  });
});
