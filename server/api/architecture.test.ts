import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const API_ROOT = path.resolve(__dirname);
const FORBIDDEN_PACKAGES = /^(react|react-dom|pg|exceljs|@prisma|@heroui)(\/|$)|^next(\/|$)/;
const PERSISTENCE_LAYERS = /^@\/server\/(db|infrastructure)(\/|$)/;
const IMPORT_RE = /(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return full.endsWith(".ts") && !full.endsWith(".test.ts") ? [full] : [];
  });
}

describe("API layering", () => {
  it("speaks tRPC and Clerk but touches no UI or database package", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(API_ROOT)) {
      for (const m of readFileSync(file, "utf8").matchAll(IMPORT_RE)) {
        const spec = (m[1] ?? m[2])!;
        if (FORBIDDEN_PACKAGES.test(spec)) offenders.push(`${path.relative(API_ROOT, file)} -> ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("reaches persistence only through the composition root", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(API_ROOT)) {
      if (path.basename(file) === "composition.ts") continue;
      for (const m of readFileSync(file, "utf8").matchAll(IMPORT_RE)) {
        const spec = (m[1] ?? m[2])!;
        if (PERSISTENCE_LAYERS.test(spec)) offenders.push(`${path.relative(API_ROOT, file)} -> ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
