import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Component tests: jsdom plus Testing Library. Pure logic belongs in the node tier (vitest.config.mts).
const root = realpathSync.native(path.dirname(fileURLToPath(import.meta.url)));

export default defineConfig({
  root,
  test: {
    environment: "jsdom",
    include: ["{app,components,lib}/**/*.ui.test.tsx"],
    setupFiles: ["./vitest.setup.ts"],
  },
  resolve: {
    alias: { "@": root },
  },
});
