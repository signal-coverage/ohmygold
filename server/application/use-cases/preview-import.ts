import { z } from "zod";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireActiveLedger, requireOwner } from "@/server/application/use-cases/guards";
import { replayWorkbook, workbookInput, type AccountBelowZero, type ImportSummary, type ImportedBalance, type ReplayResult } from "@/server/application/use-cases/replay-workbook";
import type { WorkbookIssue } from "@/server/application/workbook/errors";
import type { WorkbookData } from "@/server/application/workbook/model";

const schema = z.object({ ...workbookInput, replaceLedgerId: z.uuid().optional() });

export interface PreviewImportInput {
  actor: Actor;
  data: WorkbookData;
  /** SHA-256 of the file, lowercase hex. */
  fileHash: string;
  name: string;
  /** The ledger the import would archive. */
  replaceLedgerId?: string;
}

export interface ImportPreview {
  /** Whether the import would succeed as things stand. */
  ok: boolean;
  issues: WorkbookIssue[];
  summary: ImportSummary;
  balances: ImportedBalance[];
  /** The money accounts the file leaves below zero as of now. They do not stop the import. */
  belowZero: AccountBelowZero[];
  /** One per ledger of the actor that already came from this file, oldest first. */
  warnings: { code: "ALREADY_IMPORTED"; importedAt: string }[];
  /** The ledger to replace as it is now: replacing it later is refused if `lastSeq` moved. */
  target?: { ledgerId: string; lastSeq: string };
}

/** Carries the result of a refused replay out of its unit of work, which must not reach the checks at commit. */
class Refused extends Error {
  constructor(readonly result: ReplayResult) {
    super("se rechazó el archivo");
  }
}

/** Runs the whole import in a dry run: what it reports is what importing the file now would do. Nothing is stored. */
export async function previewImport(deps: UseCaseDeps, input: PreviewImportInput): Promise<ImportPreview> {
  const { actor, data } = input;
  const { name, fileHash, replaceLedgerId } = parseInput(schema, input);

  const target =
    replaceLedgerId === undefined
      ? undefined
      : await deps.uow.run({ ledgerId: replaceLedgerId, actor, mode: "read" }, async (tx) => {
          await requireOwner(tx, actor, "reemplazar un libro");
          const { lastSeq } = await requireActiveLedger(tx, replaceLedgerId);
          return { ledgerId: replaceLedgerId, lastSeq: String(lastSeq) };
        });

  const ledgerId = deps.ids.newId();
  let warnings: ImportPreview["warnings"] = [];
  let result: ReplayResult;
  try {
    result = await deps.uow.run(
      { ledgerId, actor, mode: "create" },
      async (tx) => {
        warnings = (await tx.imports.byFileHash(fileHash)).map((r) => ({ code: "ALREADY_IMPORTED", importedAt: r.importedAt.toISOString() }));
        const replayed = await replayWorkbook(tx, deps, { ledgerId, actor, name, fileHash, data });
        if (replayed.issues.length > 0) throw new Refused(replayed);
        return replayed;
      },
      { dryRun: true },
    );
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    result = error.result;
  }
  const { issues, summary, balances, belowZero } = result;
  return { ok: issues.length === 0, issues, summary, balances, belowZero, warnings, ...(target && { target }) };
}
