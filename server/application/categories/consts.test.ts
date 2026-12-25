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

  it("takes a name typed composed or decomposed as one name", () => {
    const composed = "Caf\u00e9";
    const decomposed = "Cafe\u0301";
    expect(normalizeCategoryName(decomposed)).toBe(composed);
    expect(categoryNameKey(decomposed)).toBe(categoryNameKey(composed));
  });

  it("tells the four movement types with categories from the others", () => {
    expect(["EXPENSE", "INCOME", "TRANSFER", "CONVERSION"].every(isCategoryType)).toBe(true);
    expect(isCategoryType("ADJUSTMENT")).toBe(false);
    expect(isCategoryType("expense")).toBe(false);
  });
});
