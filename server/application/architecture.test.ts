import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APPLICATION_ROOT = path.resolve(__dirname);
const FORBIDDEN_PACKAGES = /^(next|react|react-dom|pg|@prisma|@trpc|@clerk|@heroui)(\/|$)/;
const FORBIDDEN_LAYERS = /^@\/server\/(db|infrastructure)(\/|$)/;
const IMPORT_RE = /(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

export function forbiddenImports(source: string): string[] {
  const found: string[] = [];
  for (const m of source.matchAll(IMPORT_RE)) {
    const spec = m[1] ?? m[2];
    if (FORBIDDEN_PACKAGES.test(spec) || FORBIDDEN_LAYERS.test(spec)) found.push(spec);
  }
  return found;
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
    [`import { d } from "@/server/domain";\nimport { z } from "zod";\nimport { randomUUID } from "node:crypto";`, []],
  ])("flags forbidden imports in %j", (source, expected) => {
    expect(forbiddenImports(source)).toEqual(expected);
  });
});

describe("application layering", () => {
  it("imports no framework, driver, database or infrastructure module", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(APPLICATION_ROOT)) {
      for (const spec of forbiddenImports(readFileSync(file, "utf8"))) offenders.push(`${path.relative(APPLICATION_ROOT, file)} -> ${spec}`);
    }
    expect(offenders).toEqual([]);
  });
});
