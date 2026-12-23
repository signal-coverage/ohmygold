import { z } from "zod";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";

const schema = z.object({ ledgerId: z.uuid(), actor: z.object({ userId: z.string().min(1) }) });

export interface ImportDto {
  id: string;
  /** Code of the export the workbook came from. */
  exportCode: string;
  /** SHA-256 of the file, lowercase hex. */
  fileHash: string;
  importedAt: string;
}

/** The workbook a ledger was imported from, oldest first; empty for one that was not. Any member may read it. */
export async function listImports(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor }): Promise<ImportDto[]> {
  const { ledgerId, actor } = parseInput(schema, input);
  const records = await deps.uow.run({ ledgerId, actor, mode: "read" }, (tx) => tx.imports.list());
  return records.map(({ id, exportCode, fileHash, importedAt }) => ({ id, exportCode, fileHash, importedAt: importedAt.toISOString() }));
}
