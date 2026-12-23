import { describe, expect, it } from "vitest";
import { ForbiddenError, NotAMemberError, ValidationError } from "@/server/application/errors";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { advanceLockedThrough } from "@/server/application/use-cases/advance-locked-through";
import { reopenPeriod } from "@/server/application/use-cases/reopen-period";
import { LedgerArchivedError, PeriodLockedError } from "@/server/domain";

async function setup() {
  const base = await setupPostingWorld();
  const deps = base.world.deps;
  const lock = (date: string, actor = OWNER) => advanceLockedThrough(deps, { ledgerId: base.ledgerId, actor, date });
  const reopen = (date: string, reason = "forgot an invoice", actor = OWNER) => reopenPeriod(deps, { ledgerId: base.ledgerId, actor, date, reason });
  const lockedThrough = async () => (await base.run("read", (tx) => tx.ledgers.get()))?.lockedThrough;
  return { ...base, lock, reopen, lockedThrough };
}

describe("advanceLockedThrough", () => {
  it("locks the period, audits it, and stops postings dated inside it", async () => {
    const { lock, lockedThrough, post, commands, run } = await setup();
    await lock("2026-03-05");
    expect(await lockedThrough()).toBe("2026-03-05");
    const audit = (await run("read", (tx) => tx.audit.all())).at(-1);
    expect(audit).toMatchObject({ action: "PERIOD_LOCKED", entityType: "ledger", actorId: OWNER.userId });
    expect(audit?.before).toEqual({ lockedThrough: null });
    expect(audit?.after).toEqual({ lockedThrough: "2026-03-05" });
    await expect(post(commands.opening({ effectiveAt: "2026-03-05T12:00:00.000Z" }))).rejects.toBeInstanceOf(PeriodLockedError);
    await expect(post(commands.opening({ effectiveAt: "2026-03-06T12:00:00.000Z" }))).resolves.toMatchObject({ replayed: false });
  });

  it("only moves forward: an earlier date is rejected, the same date is a no-op", async () => {
    const { lock, lockedThrough, run } = await setup();
    await lock("2026-03-05");
    const before = (await run("read", (tx) => tx.audit.all())).length;
    await expect(lock("2026-03-04")).rejects.toBeInstanceOf(ValidationError);
    await lock("2026-03-05");
    expect(await lockedThrough()).toBe("2026-03-05");
    expect((await run("read", (tx) => tx.audit.all())).length).toBe(before);
    await lock("2026-03-08");
    expect(await lockedThrough()).toBe("2026-03-08");
  });

  it("rejects a future date, measured in the ledger timezone", async () => {
    const { lock, world, lockedThrough } = await setup();
    world.clock.set(new Date("2026-03-20T02:30:00.000Z")); // still the 19th in Buenos Aires
    await expect(lock("2026-03-20")).rejects.toBeInstanceOf(ValidationError);
    await lock("2026-03-18");
    expect(await lockedThrough()).toBe("2026-03-18");
  });

  it("refuses to lock today: a day that has not ended would wedge every posting and default-dated reversal of the day", async () => {
    const { lock, lockedThrough, world } = await setup();
    world.clock.set(new Date("2026-03-20T15:00:00.000Z"));
    await expect(lock("2026-03-20")).rejects.toBeInstanceOf(ValidationError);
    expect(await lockedThrough()).toBeUndefined();
    await lock("2026-03-19");
    expect(await lockedThrough()).toBe("2026-03-19");
  });

  it("rejects a malformed date", async () => {
    const { lock } = await setup();
    await expect(lock("2026-02-30")).rejects.toBeInstanceOf(ValidationError);
    await expect(lock("yesterday")).rejects.toBeInstanceOf(ValidationError);
  });

  it("lets an EDITOR lock, forbids a VIEWER, rejects a stranger and an archived ledger", async () => {
    const { lock, run } = await setup();
    await run("write", async (tx) => {
      await tx.members.add("editor", "EDITOR");
      await tx.members.add("viewer", "VIEWER");
    });
    await expect(lock("2026-03-01", { userId: "editor" })).resolves.toBeUndefined();
    await expect(lock("2026-03-02", { userId: "viewer" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(lock("2026-03-02", { userId: "stranger" })).rejects.toBeInstanceOf(NotAMemberError);
    await run("write", (tx) => tx.ledgers.update({ status: "ARCHIVED" }));
    await expect(lock("2026-03-03")).rejects.toBeInstanceOf(LedgerArchivedError);
  });
});

describe("reopenPeriod", () => {
  it("moves the lock back, audits before and after with the reason, and reopens posting", async () => {
    const { lock, reopen, lockedThrough, run, post, commands } = await setup();
    await lock("2026-03-08");
    await reopen("2026-03-02", "forgot an invoice");
    expect(await lockedThrough()).toBe("2026-03-02");
    const audit = (await run("read", (tx) => tx.audit.all())).at(-1);
    expect(audit).toMatchObject({ action: "PERIOD_REOPENED", entityType: "ledger", actorId: OWNER.userId });
    expect(audit?.before).toEqual({ lockedThrough: "2026-03-08" });
    expect(audit?.after).toEqual({ lockedThrough: "2026-03-02", reason: "forgot an invoice" });
    await expect(post(commands.opening({ effectiveAt: "2026-03-05T12:00:00.000Z" }))).resolves.toMatchObject({ replayed: false });
  });

  it("is OWNER only", async () => {
    const { lock, reopen, run, lockedThrough } = await setup();
    await lock("2026-03-08");
    await run("write", (tx) => tx.members.add("editor", "EDITOR"));
    await expect(reopen("2026-03-02", "why not", { userId: "editor" })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await lockedThrough()).toBe("2026-03-08");
  });

  it("needs a non-blank reason", async () => {
    const { lock, reopen } = await setup();
    await lock("2026-03-08");
    await expect(reopen("2026-03-02", "   ")).rejects.toBeInstanceOf(ValidationError);
  });

  it("must move the lock back: a later or equal date, or no lock at all, is rejected", async () => {
    const { lock, reopen } = await setup();
    await expect(reopen("2026-03-02")).rejects.toBeInstanceOf(ValidationError);
    await lock("2026-03-08");
    await expect(reopen("2026-03-08")).rejects.toBeInstanceOf(ValidationError);
    await expect(reopen("2026-03-09")).rejects.toBeInstanceOf(ValidationError);
  });

  it("refuses an archived ledger", async () => {
    const { lock, reopen, run } = await setup();
    await lock("2026-03-08");
    await run("write", (tx) => tx.ledgers.update({ status: "ARCHIVED" }));
    await expect(reopen("2026-03-02")).rejects.toBeInstanceOf(LedgerArchivedError);
  });
});
