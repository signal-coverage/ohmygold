import { z } from "zod";
import { IdempotencyConflictError, NotAMemberError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { replayWorkbook, workbookInput } from "@/server/application/use-cases/replay-workbook";
import { WorkbookError } from "@/server/application/workbook/errors";
import type { WorkbookData } from "@/server/application/workbook/model";

const schema = z.object({ ...workbookInput, ledgerId: z.uuid(), mode: z.literal("new") });

export interface ImportWorkbookInput {
  actor: Actor;
  data: WorkbookData;
  /** SHA-256 of the file, lowercase hex. */
  fileHash: string;
  /** Name of the new ledger. */
  name: string;
  /** Chosen by the client: it is the idempotency key of the import. */
  ledgerId: string;
  mode: "new";
}

/**
 * Creates a ledger, owned by the actor, with the content of a workbook. All or nothing: a file with any problem throws a
 * `WorkbookError` that lists them and stores nothing. The same file under the same ledger id again is a no-op
 * (`replayed: true`), whatever the name; another file under that id is a conflict.
 */
export async function importWorkbook(deps: UseCaseDeps, input: ImportWorkbookInput): Promise<{ ledgerId: string; replayed: boolean }> {
  const { actor, data } = input;
  const { ledgerId, name, fileHash } = parseInput(schema, input);

  return deps.uow.run({ ledgerId, actor, mode: "create" }, async (tx) => {
    if (await tx.ledgers.get()) {
      if (!(await tx.members.get(actor.userId))) throw new NotAMemberError(actor.userId, ledgerId);
      const same = (await tx.imports.byFileHash(fileHash)).some((record) => record.resultingLedgerId === ledgerId);
      if (!same) throw new IdempotencyConflictError(ledgerId);
      return { ledgerId, replayed: true };
    }
    const { issues } = await replayWorkbook(tx, deps, { ledgerId, actor, name, fileHash, data });
    if (issues.length > 0) throw new WorkbookError(issues);
    return { ledgerId, replayed: false };
  });
}
