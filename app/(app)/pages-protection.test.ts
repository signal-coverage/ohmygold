import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The proxy does not guard pages: Clerk deprecated path matching in favour of a check in each resource.
const root = join(process.cwd(), "app", "(app)");
const pages = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) => /(^|[\\/])page\.tsx$/.test(file));

describe("signed-in pages", () => {
  it("finds the pages", () => {
    expect(pages.length).toBeGreaterThan(10);
  });

  it.each(pages)("%s asks for a session before rendering", (page) => {
    expect(readFileSync(join(root, page), "utf8")).toMatch(/^\s*await auth\.protect\(\);$/m);
  });
});
