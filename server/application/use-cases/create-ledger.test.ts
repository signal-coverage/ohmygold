import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { IdempotencyConflictError, ValidationError } from "@/server/application/errors";
import { SYSTEM_ACCOUNT_SPECS } from "@/server/application/system-keys";
import { testWorld } from "@/server/application/testing/deps";
import { OWNER } from "@/server/application/testing/fixtures";
import { createLedger } from "@/server/application/use-cases/create-ledger";
import { toChainRows } from "@/server/application/audit";
import { verifyChain } from "@/server/domain";

const input = (over: Partial<Parameters<typeof createLedger>[1]> = {}) => ({
  ledgerId: randomUUID(),
  name: "Household",
  functionalCurrency: "ARS",
  timezone: "America/Argentina/Buenos_Aires",
  actor: OWNER,
  ...over,
});

describe("createLedger", () => {
  it("creates the ledger, makes the creator its OWNER and seeds every system account", async () => {
    const { deps, unitOfWork } = testWorld();
    const params = input();
    expect(await createLedger(deps, params)).toEqual({ ledgerId: params.ledgerId, created: true });
    await unitOfWork.run({ ledgerId: params.ledgerId, actor: OWNER, mode: "read" }, async (tx) => {
      expect(await tx.ledgers.get()).toMatchObject({ id: params.ledgerId, name: "Household", timezone: params.timezone, status: "ACTIVE", lastSeq: 0 });
      expect((await tx.ledgers.get())?.functional.code).toBe("ARS");
      expect(await tx.members.get(OWNER.userId)).toEqual({ role: "OWNER" });
      const accounts = await tx.accounts.all();
      expect(accounts).toHaveLength(SYSTEM_ACCOUNT_SPECS.length);
      expect(accounts.every((a) => a.isSystem && a.status === "OPEN" && a.openedAt === "1900-01-01")).toBe(true);
      expect([...(await tx.accounts.systemKeys()).keys()].sort()).toEqual(SYSTEM_ACCOUNT_SPECS.map((s) => s.key).sort());
    });
  });

  it("writes exactly one LEDGER_CREATED audit row by the creator", async () => {
    const { deps, unitOfWork, clock } = testWorld();
    const params = input();
    await createLedger(deps, params);
    const rows = await unitOfWork.run({ ledgerId: params.ledgerId, actor: OWNER, mode: "read" }, (tx) => tx.audit.all());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ seq: 1, actorId: OWNER.userId, action: "LEDGER_CREATED", entityType: "ledger", entityId: params.ledgerId, at: clock.now() });
    expect(rows[0]?.after).toMatchObject({ name: "Household", functionalCurrency: "ARS", timezone: params.timezone });
    expect(verifyChain(toChainRows(params.ledgerId, rows))).toEqual({ ok: true });
  });

  it("rejects a functional currency outside the catalog, a bad timezone, a blank name and a malformed id, listing every issue", async () => {
    const { deps } = testWorld();
    await expect(createLedger(deps, input({ functionalCurrency: "XXX" }))).rejects.toBeInstanceOf(ValidationError);
    await expect(createLedger(deps, input({ timezone: "Mars/Olympus" }))).rejects.toBeInstanceOf(ValidationError);
    await expect(createLedger(deps, input({ name: "   " }))).rejects.toBeInstanceOf(ValidationError);
    const error = await createLedger(deps, input({ ledgerId: "not-a-uuid", name: "", timezone: "Mars/Olympus" })).catch((e: unknown) => e);
    expect((error as ValidationError).issues.length).toBeGreaterThanOrEqual(3);
  });

  it("creates nothing when validation fails", async () => {
    const { deps, state } = testWorld();
    await createLedger(deps, input({ functionalCurrency: "XXX" })).catch(() => undefined);
    expect(state.ledgers.size).toBe(0);
  });

  it("is idempotent on the ledger id: the same parameters replay with created false and no second audit row", async () => {
    const { deps, unitOfWork } = testWorld();
    const params = input();
    await createLedger(deps, params);
    expect(await createLedger(deps, { ...params, name: "  Household  " })).toEqual({ ledgerId: params.ledgerId, created: false });
    const rows = await unitOfWork.run({ ledgerId: params.ledgerId, actor: OWNER, mode: "read" }, async (tx) => ({ audit: await tx.audit.all(), accounts: await tx.accounts.all() }));
    expect(rows.audit).toHaveLength(1);
    expect(rows.accounts).toHaveLength(SYSTEM_ACCOUNT_SPECS.length);
  });

  it("conflicts when the same ledger id comes back with different parameters", async () => {
    const { deps } = testWorld();
    const params = input();
    await createLedger(deps, params);
    await expect(createLedger(deps, { ...params, name: "Other" })).rejects.toBeInstanceOf(IdempotencyConflictError);
    await expect(createLedger(deps, { ...params, functionalCurrency: "USD" })).rejects.toBeInstanceOf(IdempotencyConflictError);
    await expect(createLedger(deps, { ...params, timezone: "UTC" })).rejects.toBeInstanceOf(IdempotencyConflictError);
  });

  it("never lets a stranger replay or take over someone else's ledger id", async () => {
    const { deps, unitOfWork } = testWorld();
    const params = input();
    await createLedger(deps, params);
    await expect(createLedger(deps, { ...params, actor: { userId: "intruder" } })).rejects.toMatchObject({ code: "NOT_A_MEMBER" });
    const members = await unitOfWork.run({ ledgerId: params.ledgerId, actor: OWNER, mode: "read" }, async (tx) => tx.members.get("intruder"));
    expect(members).toBeNull();
  });

  it("serializes two concurrent creations of the same ledger into one", async () => {
    const { deps, state } = testWorld();
    const params = input();
    const results = await Promise.all([createLedger(deps, params), createLedger(deps, params)]);
    expect(results.map((r) => r.created).sort()).toEqual([false, true]);
    expect(state.ledgers.size).toBe(1);
  });

  it("seeds a Fees account and a separate Taxes account", async () => {
    const { deps, unitOfWork } = testWorld();
    const params = input();
    await createLedger(deps, params);
    const accounts = await unitOfWork.run({ ledgerId: params.ledgerId, actor: OWNER, mode: "read" }, (tx) => tx.accounts.info());
    expect(accounts.find((a) => a.systemKey === "FEES_AND_TAXES")).toMatchObject({ name: "Fees", kind: "EXPENSE", isSystem: true });
    expect(accounts.find((a) => a.systemKey === "TAXES")).toMatchObject({ name: "Taxes", kind: "EXPENSE", subtype: "TAXES", isSystem: true });
  });
});
