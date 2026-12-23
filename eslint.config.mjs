import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Emitted by `prisma contract emit`; never hand-edited.
    "server/db/contract.d.ts",
    "server/db/migrations/snapshots/**",
    // Git-ignored agent tooling: not this project's code.
    ".agents/**",
    ".claude/**",
    ".cursor/**",
    ".devin/**",
    ".github/modernize/**",
  ]),
  {
    // HeroUI is wrapped once, so customization lives in one place (spec section 11).
    files: ["**/*.{ts,tsx,mts,js,jsx,mjs}"],
    ignores: ["components/ui/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@heroui/*", "@heroui/*/**"],
              message: "Import the project's wrapper from `@/components/ui/*`; only components/ui may import HeroUI.",
            },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
