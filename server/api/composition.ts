import { randomUUID } from "node:crypto";
import { ImportSlots } from "@/server/api/import-slots";
import type { WorkbookFiles } from "@/server/api/workbook-http";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import { createDb } from "@/server/db/client";
import { MAX_FILE_BYTES } from "@/server/infrastructure/excel/limits";
import { createUnitOfWork } from "@/server/infrastructure/prisma/unit-of-work";

declare global {
  // Survives hot reloads in development, so one process opens one connection pool.
  var __ohmygoldDeps: UseCaseDeps | undefined;
  // Next may load this module once per route: the preview and the import must still count together.
  var __ohmygoldImportSlots: ImportSlots | undefined;
}

/**
 * The composition root: the one place that knows which database, clock and id source the use cases run on.
 * Reads `DATABASE_URL` from the environment on first use (never at import) and connects as `ohmygold_app` so row level security applies.
 */
export function getDeps(): UseCaseDeps {
  if (globalThis.__ohmygoldDeps) return globalThis.__ohmygoldDeps;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set: the API cannot reach the database. Set it in the server environment (see README).");
  const db = createDb(url);
  globalThis.__ohmygoldDeps = {
    uow: createUnitOfWork(db, { assumeRole: "ohmygold_app" }),
    // Without the caller's wall clock (see wall-clock.ts), the books' "now" is UTC.
    clock: { now: () => new Date(), wallNow: () => new Date() },
    ids: { newId: randomUUID },
  };
  return globalThis.__ohmygoldDeps;
}

export function getImportSlots(): ImportSlots {
  return (globalThis.__ohmygoldImportSlots ??= new ImportSlots());
}

/** The `.xlsx` adapter, loaded on first use: the tRPC route shares this module and never opens a workbook. */
export function getWorkbookFiles(): WorkbookFiles {
  return {
    maxFileBytes: MAX_FILE_BYTES,
    read: async (bytes, filename, limits) => (await import("@/server/infrastructure/excel/reader")).readWorkbook(bytes, filename, limits),
    write: async (data, opts) => (await import("@/server/infrastructure/excel/writer")).writeWorkbook(data, opts),
  };
}
