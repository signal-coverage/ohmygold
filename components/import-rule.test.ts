import path from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
const eslint = new ESLint({ cwd: root });

async function restrictedImports(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, filePath) });
  return result!.messages.filter((m) => m.ruleId === "no-restricted-imports" && m.severity === 2).map((m) => m.message);
}

const HEROUI = 'import { Button } from "@heroui/react";\nexport const used = Button;\n';

describe("HeroUI import rule", () => {
  it.each([
    ["a page", "app/page.tsx"],
    ["a shared component", "components/AppShell/AppShell.tsx"],
    ["a page-local folder that happens to be called ui", "app/(app)/journal/components/ui/Thing.tsx"],
    ["a library file", "lib/forms/useForm.ts"],
  ])("rejects @heroui/react in %s", async (_name, file) => {
    const messages = await restrictedImports(file, HEROUI);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("components/ui");
  }, 30_000);

  it("rejects HeroUI subpaths and its styles package too", async () => {
    expect(await restrictedImports("app/page.tsx", 'export { Button } from "@heroui/react/button";\n')).toHaveLength(1);
    expect(await restrictedImports("app/page.tsx", 'export { buttonVariants } from "@heroui/styles";\n')).toHaveLength(1);
  }, 30_000);

  it("allows it inside components/ui", async () => {
    expect(await restrictedImports("components/ui/Button/Button.tsx", HEROUI)).toEqual([]);
  }, 30_000);
});
