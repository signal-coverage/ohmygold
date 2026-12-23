import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Normalise the drive-letter case on Windows (c:\ vs C:\). A mismatch makes Vitest
// load two copies of itself and fail with "failed to find the current suite".
const root = realpathSync.native(path.dirname(fileURLToPath(import.meta.url)));

export default defineConfig({
  root,
  test: {
    environment: "node",
    include: ["{server,lib,components,app}/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/*.db.test.ts"],
  },
  resolve: {
    alias: { "@": root },
  },
});
