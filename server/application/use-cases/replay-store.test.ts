import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { LedgerTx } from "@/server/application/ports";
import { largeWorkbook } from "@/server/application/testing/large-workbook";
import { OWNER } from "@/server/application/testing/fixtures";
import { FILE_HASH, setupRichLedger } from "@/server/application/testing/rich-ledger";
import { replayStore } from "@/server/application/use-cases/replay-store";
import { replayWorkbook } from "@/server/application/use-cases/replay-workbook";

describe("replayStore", () => {
  it("answers from memory what the store would answer, after every entry", async () => {
    const { world, data } = await setupRichLedger();
    let compared = 0;
    const byId = <T extends { id: string }>(rows: readonly T[]) => [...rows].sort((a, b) => (a.id < b.id ? -1 : 1));

    for (const file of [data, await largeWorkbook(60)]) {
      const ledgerId = randomUUID();
      await world.unitOfWork.run({ ledgerId, actor: OWNER, mode: "create" }, async (tx) => {
        // `replayWorkbook` wraps the store itself; wrapping it here too gives this test a view of the same writes.
        const view = replayStore(tx);
        const compare = async () => {
          compared++;
          expect(byId(await view.lots.all())).toEqual(byId(await tx.lots.all()));
          expect(byId(await view.accounts.all())).toEqual(byId(await tx.accounts.all()));
          expect(await view.accounts.systemKeys()).toEqual(await tx.accounts.systemKeys());
          for (const { id, currency } of (await tx.accounts.all()).filter((a) => a.currency !== undefined)) {
            for (const ignoreReversalOf of [undefined, (await tx.entries.all()).at(-1)?.reversesEntryId]) {
              const opts = ignoreReversalOf === undefined ? undefined : { ignoreReversalOf };
              expect(await view.lots.lastActivity(id, currency!, opts)).toEqual(await tx.lots.lastActivity(id, currency!, opts));
            }
          }
        };
        const observed: LedgerTx = { ...view, ledgers: { ...view.ledgers, bumpSeq: async () => (await compare(), view.ledgers.bumpSeq()) } };
        expect((await replayWorkbook(observed, world.deps, { ledgerId, actor: OWNER, name: "Copy", fileHash: FILE_HASH, data: file })).issues).toEqual([]);
        await compare();
      });
    }
    expect(compared).toBe(data.operations.length + 60 + 2);
  });
});
