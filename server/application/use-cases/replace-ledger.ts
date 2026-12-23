import { z } from "zod";
import { NotAMemberError } from "@/server/application/errors";
import type { Actor, LedgerTx } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireOwner } from "@/server/application/use-cases/guards";
import { importWorkbook } from "@/server/application/use-cases/import-workbook";
import type { WorkbookData } from "@/server/application/workbook/model";
import { LedgerArchivedError } from "@/server/domain";

const REPLACED = "LEDGER_REPLACED";

const schema = z
  .object({
    ledgerId: z.uuid(),
    replace: z.object({ ledgerId: z.uuid(), expectedLastSeq: z.string().regex(/^\d{1,15}$/, "debe ser el lastSeq que devolvió la revisión") }),
    confirm: z.literal(true, "hay que confirmar el reemplazo del libro"),
  })
  .refine((i) => i.ledgerId !== i.replace.ledgerId, { message: "un libro no se puede reemplazar a sí mismo", path: ["replace", "ledgerId"] });

export interface ImportAndReplaceInput {
  actor: Actor;
  data: WorkbookData;
  /** SHA-256 of the file, lowercase hex. */
  fileHash: string;
  /** Name of the new ledger. */
  name: string;
  /** Chosen by the client: it is the idempotency key of the whole call. */
  ledgerId: string;
  /** The ledger to archive and the `lastSeq` it had in the preview the user agreed to. */
  replace: { ledgerId: string; expectedLastSeq: string };
  /** Must be `true`. */
  confirm: boolean;
}

export interface ImportAndReplaceResult {
  ledgerId: string;
  /** Set when the old ledger was archived. */
  archivedLedgerId?: string;
  /** False when the old ledger changed after the preview: the new ledger exists and the old one was left alone. */
  replaced: boolean;
}

/**
 * Imports a workbook into a new ledger and then archives the ledger it replaces, which stays readable. They are two
 * transactions: the old ledger is only touched once the new one is complete, and never when it changed since the preview.
 * Sending the same call again resumes or repeats it without importing or archiving twice. OWNER of the old ledger only.
 */
export async function importAndReplace(deps: UseCaseDeps, input: ImportAndReplaceInput): Promise<ImportAndReplaceResult> {
  const { ledgerId, replace } = parseInput(schema, input);
  const { actor, data, fileHash, name } = input;
  const old = { ledgerId: replace.ledgerId, actor };

  // Refuse what can never be replaced before creating anything.
  await deps.uow.run({ ...old, mode: "read" }, async (tx) => {
    if ((await stateOf(tx, old, ledgerId)) === "ARCHIVED") throw new LedgerArchivedError();
  });

  await importWorkbook(deps, { actor, data, fileHash, name, ledgerId, mode: "new" });

  const replaced = await deps.uow.run({ ...old, mode: "write" }, async (tx) => {
    const state = await stateOf(tx, old, ledgerId);
    if (state === "ARCHIVED") return false;
    if (state === "REPLACED") return true;
    if (state.lastSeq !== Number(replace.expectedLastSeq)) return false;

    await tx.ledgers.update({ status: "ARCHIVED" });
    await tx.audit.append({
      actorId: actor.userId,
      action: REPLACED,
      entityType: "ledger",
      entityId: old.ledgerId,
      before: { status: "ACTIVE" },
      after: { status: "ARCHIVED", replacedBy: ledgerId, fileHash },
    });
    return true;
  });
  return { ledgerId, ...(replaced && { archivedLedgerId: old.ledgerId }), replaced };
}

/** An archived ledger is either the work of an earlier attempt of this same call (`REPLACED`) or of somebody else. */
async function stateOf(tx: LedgerTx, old: { ledgerId: string; actor: Actor }, newLedgerId: string): Promise<"REPLACED" | "ARCHIVED" | { lastSeq: number }> {
  await requireOwner(tx, old.actor, "reemplazar un libro");
  const ledger = await tx.ledgers.get();
  if (!ledger) throw new NotAMemberError(old.actor.userId, old.ledgerId);
  if (ledger.status !== "ARCHIVED") return { lastSeq: ledger.lastSeq };
  const byThisCall = (await tx.audit.all()).some((a) => a.action === REPLACED && (a.after as { replacedBy?: unknown } | null)?.replacedBy === newLedgerId);
  return byThisCall ? "REPLACED" : "ARCHIVED";
}
