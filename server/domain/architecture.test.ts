import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const DOMAIN_ROOT = path.resolve(__dirname);
const FORBIDDEN = /^(next|react|react-dom|exceljs|@prisma|@trpc|@clerk|@heroui)(\/|$)/;
const IMPORT_RE = /(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return full.endsWith(".ts") && !full.endsWith("architecture.test.ts") ? [full] : [];
  });
}

describe("domain purity", () => {
  it("imports no framework or infrastructure package", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(DOMAIN_ROOT)) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(IMPORT_RE)) {
        const spec = m[1] ?? m[2];
        const outsideDomain = spec.startsWith("@/server/") && !spec.startsWith("@/server/domain");
        if (FORBIDDEN.test(spec) || outsideDomain) offenders.push(`${path.relative(DOMAIN_ROOT, file)} -> ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
