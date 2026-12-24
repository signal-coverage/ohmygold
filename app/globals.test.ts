import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// jsdom neither runs Tailwind nor cascades layers, so the theme is checked where it is declared.
const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** What the rule with exactly this selector declares. */
function declarations(selector: string): string[] {
  const rule = [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].find(([, found]) => found!.trim() === selector);
  return (rule?.[2] ?? "")
    .split(";")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

describe("the app's colours", () => {
  it("are declared once, on the root, so every route has them", () => {
    expect(declarations(":root")).toEqual(["--background: oklch(0.96 0.004 286)", "--surface: var(--white)", "--accent: var(--eclipse)", "--accent-foreground: var(--snow)", "--radius: 0.75rem"]);
  });

  it("depend on no route: nothing opts in with a class, and nothing is looked for on the page", () => {
    expect(css).not.toContain("wallet-theme");
    expect(css).not.toContain(":has(");
  });
});
