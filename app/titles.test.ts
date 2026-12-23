import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pages = globSync("app/**/page.tsx").map((path) => path.replaceAll("\\", "/"));
// "/" only redirects.
const titled = pages.filter((path) => path !== "app/(app)/page.tsx");
const titleOf = (path: string) => /export const metadata: Metadata = \{ title: "([^"]+)" \};/.exec(readFileSync(path, "utf8"))?.[1];

describe("page titles", () => {
  it("name every page, each differently, so tabs, history and screen readers tell them apart", () => {
    expect(titled.length).toBeGreaterThan(10);
    expect(titled.filter((path) => titleOf(path) === undefined)).toEqual([]);
    expect(new Set(titled.map(titleOf)).size).toBe(titled.length);
  });
});
