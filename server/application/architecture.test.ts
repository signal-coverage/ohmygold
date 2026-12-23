import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APPLICATION_ROOT = path.resolve(__dirname);
const FORBIDDEN_PACKAGES = /^(next|react|react-dom|pg|exceljs|@prisma|@trpc|@clerk|@heroui)(\/|$)/;
const FORBIDDEN_LAYERS = /^@\/server\/(db|infrastructure)(\/|$)/;
/** What the layer may import at all; its tests and `testing/` helpers may also use the test runner. */
const ALLOWED = /^(@\/server\/(domain|application)(\/|$)|zod$|node:)/;
const IMPORT_RE = /(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

export function forbiddenImports(source: string): string[] {
  const found: string[] = [];
  for (const m of source.matchAll(IMPORT_RE)) {
    const spec = m[1] ?? m[2];
    if (FORBIDDEN_PACKAGES.test(spec) || FORBIDDEN_LAYERS.test(spec)) found.push(spec);
  }
  return found;
}

/** Every import outside the allow list, for production files. */
export function unexpectedImports(source: string): string[] {
  return [...source.matchAll(IMPORT_RE)].map((m) => (m[1] ?? m[2])!).filter((spec) => !ALLOWED.test(spec));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return full.endsWith(".ts") && !full.endsWith("architecture.test.ts") ? [full] : [];
  });
}

describe("the checker", () => {
  it.each([
    [`import { PrismaClient } from "@prisma/client";`, ["@prisma/client"]],
    [`import pg from "pg";`, ["pg"]],
    [`import { createDb } from "@/server/db/client";`, ["@/server/db/client"]],
    [`export { x } from "@/server/infrastructure/prisma/store";`, ["@/server/infrastructure/prisma/store"]],
    [`const m = await import("next/server");`, ["next/server"]],
    [`import ExcelJS from "exceljs";`, ["exceljs"]],
    [`import { d } from "@/server/domain";\nimport { z } from "zod";\nimport { randomUUID } from "node:crypto";`, []],
  ])("flags forbidden imports in %j", (source, expected) => {
    expect(forbiddenImports(source)).toEqual(expected);
  });

  it("lets production files import only the domain, zod and node", () => {
    expect(unexpectedImports(`import { d } from "@/server/domain";\nimport { z } from "zod";\nimport { createHash } from "node:crypto";`)).toEqual([]);
    expect(unexpectedImports(`import JSZip from "jszip";\nimport { x } from "@/lib/x";`)).toEqual(["jszip", "@/lib/x"]);
  });
});

describe("application layering", () => {
  it("imports nothing but the domain, zod and node", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(APPLICATION_ROOT)) {
      const relative = path.relative(APPLICATION_ROOT, file);
      if (relative.endsWith(".test.ts") || relative.startsWith("testing")) continue;
      for (const spec of unexpectedImports(readFileSync(file, "utf8"))) offenders.push(`${relative} -> ${spec}`);
    }
    expect(offenders).toEqual([]);
  });

  it("imports no framework, driver, database or infrastructure module", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(APPLICATION_ROOT)) {
      for (const spec of forbiddenImports(readFileSync(file, "utf8"))) offenders.push(`${path.relative(APPLICATION_ROOT, file)} -> ${spec}`);
    }
    expect(offenders).toEqual([]);
  });
});
