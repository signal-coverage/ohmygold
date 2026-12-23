import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const EXCEL_ROOT = path.resolve(__dirname);
const EXCELJS_RE = /(?:from\s+|import\s+|import\(\s*|require\(\s*)["']exceljs(?:\/[^"']*)?["']/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name.startsWith(".")) return [];
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|mts|js|jsx|mjs)$/.test(name) ? [full] : [];
  });
}

describe("the Excel adapter", () => {
  it("recognises every way to import the library", () => {
    for (const source of [`import ExcelJS from "exceljs";`, `import type { Workbook } from 'exceljs'`, `import "exceljs"`, `await import("exceljs/lib/x")`, `require("exceljs")`]) expect(source).toMatch(EXCELJS_RE);
    expect(`import x from "exceljs-like"`).not.toMatch(EXCELJS_RE);
  });

  it("is the only place that imports exceljs", () => {
    const offenders = ["server", "app", "components", "lib"]
      .flatMap((dir) => sourceFiles(path.join(REPO_ROOT, dir)))
      .filter((file) => !file.startsWith(EXCEL_ROOT + path.sep) && !file.endsWith("architecture.test.ts") && EXCELJS_RE.test(readFileSync(file, "utf8")));
    expect(offenders.map((file) => path.relative(REPO_ROOT, file))).toEqual([]);
  });
});
