import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Database tests: slow, share one Postgres, so files run one at a time.
const root = realpathSync.native(path.dirname(fileURLToPath(import.meta.url)));

export default defineConfig({
  root,
  test: {
    environment: "node",
    include: ["server/**/*.db.test.ts"],
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
  resolve: {
    alias: { "@": root },
  },
});
