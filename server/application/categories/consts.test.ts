import { describe, expect, it } from "vitest";
import { categoryNameKey, isCategoryType, normalizeCategoryName } from "@/server/application/categories/consts";

describe("category names and types", () => {
  it("trims a name and collapses its inner spaces", () => {
    expect(normalizeCategoryName("  Comida \t  rápida ")).toBe("Comida rápida");
    expect(normalizeCategoryName("   ")).toBe("");
  });

  it("gives the same key to names that differ only in case and spaces", () => {
    expect(categoryNameKey("  comida   RÁPIDA ")).toBe(categoryNameKey("Comida rápida"));
    expect(categoryNameKey("Comida rapida")).not.toBe(categoryNameKey("Comida rápida"));
  });

  it("tells the four movement types with categories from the others", () => {
    expect(["EXPENSE", "INCOME", "TRANSFER", "CONVERSION"].every(isCategoryType)).toBe(true);
    expect(isCategoryType("ADJUSTMENT")).toBe(false);
    expect(isCategoryType("expense")).toBe(false);
  });
});
