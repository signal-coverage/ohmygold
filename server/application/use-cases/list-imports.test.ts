import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { NotAMemberError, ValidationError } from "@/server/application/errors";
import { OWNER } from "@/server/application/testing/fixtures";
import { FILE_HASH, setupRichLedger } from "@/server/application/testing/rich-ledger";
import { importWorkbook } from "@/server/application/use-cases/import-workbook";
import { listImports } from "@/server/application/use-cases/list-imports";

describe("listImports", () => {
  it("says which file a ledger came from, and nothing for one that was not imported", async () => {
    const { world, data, ledgerId: source } = await setupRichLedger();
    const ledgerId = randomUUID();
    await importWorkbook(world.deps, { actor: OWNER, data, fileHash: FILE_HASH, name: "Copy", ledgerId, mode: "new" });
    expect(await listImports(world.deps, { ledgerId, actor: OWNER })).toEqual([
      { id: expect.any(String), exportCode: data.meta.exportCode, fileHash: FILE_HASH, importedAt: world.clock.now().toISOString() },
    ]);
    expect(await listImports(world.deps, { ledgerId: source, actor: OWNER })).toEqual([]);
  });

  it("is for members only", async () => {
    const { world, ledgerId } = await setupRichLedger();
    await expect(listImports(world.deps, { ledgerId, actor: { userId: "stranger" } })).rejects.toBeInstanceOf(NotAMemberError);
    await expect(listImports(world.deps, { ledgerId: "x", actor: OWNER })).rejects.toBeInstanceOf(ValidationError);
  });
});
