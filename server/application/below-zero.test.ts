import { describe, expect, it } from "vitest";
import { BalanceBelowZeroError } from "@/server/application/errors";
import type { Clock } from "@/server/application/ports";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupWalletWorld, walletCommands } from "@/server/application/testing/wallet-world";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { createAccount } from "@/server/application/use-cases/create-account";
import { postOperation } from "@/server/application/use-cases/post-operation";
import { recordWalletMovement } from "@/server/application/use-cases/record-wallet-movement";
import { removeWalletMovement } from "@/server/application/use-cases/remove-wallet-movement";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";

// The clock reads 2026-03-10T15:00Z, so this is today, past noon.
const TODAY = "2026-03-10";
const at = (date: string) => `${date}T12:00:00.000Z`;

/** As the real wall clock, which is read off the system's: no two readings are the same instant. */
function movingClock(clock: Clock): Clock {
  let reading = 0;
  return { now: () => clock.now(), wallNow: () => new Date(clock.wallNow().getTime() + reading++) };
}

/** Every call here goes unconfirmed unless it says `confirmed: true`, unlike the wallet world's own helpers. */
async function setup({ moving = false }: { moving?: boolean } = {}) {
  const wallet = await setupWalletWorld();
  const { world, ledgerId, id, category, run } = wallet;
  const commands = walletCommands(wallet);
  const base = { ledgerId, actor: OWNER };
  const deps = moving ? { ...world.deps, clock: movingClock(world.clock) } : world.deps;

  const movement = {
    expense: (account: string, amount: string, date: string, over: Record<string, unknown> = {}) => ({
      kind: "EXPENSE",
      idempotencyKey: crypto.randomUUID(),
      accountId: id(account),
      categoryId: category("Comida"),
      amount,
      at: at(date),
      note: "",
      ...over,
    }),
    income: (account: string, amount: string, date: string, over: Record<string, unknown> = {}) => ({
      kind: "INCOME",
      idempotencyKey: crypto.randomUUID(),
      accountId: id(account),
      categoryId: category("Sueldo"),
      amount,
      at: at(date),
      note: "",
      ...over,
    }),
    move: (from: string, to: string, amount: string, date: string, over: Record<string, unknown> = {}) => ({
      kind: "MOVE",
      idempotencyKey: crypto.randomUUID(),
      accountId: id(from),
      toAccountId: id(to),
      categoryId: category("Transferencias"),
      amount,
      at: at(date),
      note: "",
      ...over,
    }),
  };

  const record = (body: Record<string, unknown>, confirmed?: boolean) =>
    recordWalletMovement(deps, { ...base, movement: body, ...(confirmed !== undefined && { confirmed }) });
  const remove = (operationId: string, over: { idempotencyKey?: string; confirmed?: boolean } = {}) =>
    removeWalletMovement(deps, { ...base, operationId, idempotencyKey: crypto.randomUUID(), ...over });
  /** `command` as the world's command builders give it: with its `categoryId` inside, which goes beside it. */
  const post = ({ categoryId, ...command }: Record<string, unknown>, confirmed?: boolean) =>
    postOperation(deps, {
      ...base,
      command: { idempotencyKey: crypto.randomUUID(), ...command },
      ...(categoryId !== undefined && { categoryId: categoryId as string }),
      ...(confirmed !== undefined && { confirmed }),
    });
  const reverse = (operationId: string, over: { idempotencyKey?: string; confirmed?: boolean } = {}) =>
    reverseOperation(deps, { ...base, operationId, idempotencyKey: crypto.randomUUID(), reason: "never happened", ...over });
  const correct = (operationId: string, { categoryId, ...replacement }: Record<string, unknown>, confirmed?: boolean, redateIfLocked?: boolean) =>
    correctOperation(deps, {
      ...base,
      operationId,
      ...(redateIfLocked !== undefined && { redateIfLocked }),
      reason: "wrong amount",
      replacement: { idempotencyKey: crypto.randomUUID(), ...replacement },
      ...(categoryId !== undefined && { categoryId: categoryId as string }),
      ...(confirmed !== undefined && { confirmed }),
    });

  /** Gives `account` its opening balance. */
  const open = (account: string, amount: string) => record({ kind: "OPENING", idempotencyKey: crypto.randomUUID(), accountId: id(account), amount });
  const balanceOf = async (account: string) => (await wallet.overview()).accounts.find((a) => a.accountId === id(account))!.balance;
  /** Everything a refused write must leave as it was. */
  const books = () =>
    run("read", async (tx) => ({
      lastSeq: (await tx.ledgers.get())!.lastSeq,
      operations: (await tx.operations.all()).length,
      entries: (await tx.entries.all()).length,
      audit: (await tx.audit.all()).length,
      accounts: (await tx.accounts.all()).length,
    }));
  /** The accounts `attempt` was refused for, after checking that it wrote nothing. */
  const refused = async (attempt: () => Promise<unknown>) => {
    const before = await books();
    const error: unknown = await attempt().then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(BalanceBelowZeroError);
    expect(await books()).toEqual(before);
    return (error as BalanceBelowZeroError).accounts;
  };
  const short = (account: string, current: string, resulting: string) => ({ accountId: id(account), name: account, currency: "ARS", current, resulting });

  return { ...wallet, commands, movement, record, remove, post, reverse, correct, open, balanceOf, books, refused, short };
}

describe("a movement that would leave an account below zero", () => {
  it("is refused with the current and the resulting balance, and writes nothing", async () => {
    const { open, record, movement, refused, short, seqCount } = await setup();
    await open("Efectivo", "1000");
    const before = await seqCount();
    expect(await refused(() => record(movement.expense("Efectivo", "1500", TODAY)))).toEqual([short("Efectivo", "1000", "-500")]);
    expect(await seqCount()).toBe(before);
  });

  it("says so in Spanish, with a stable code", async () => {
    const { open, record, movement } = await setup();
    await open("Efectivo", "1000");
    await expect(record(movement.expense("Efectivo", "1500", TODAY))).rejects.toMatchObject({
      code: "BALANCE_BELOW_ZERO",
      message: "Esta operación deja en negativo: Efectivo. Confírmela para registrarla igual.",
    });
  });

  it("is saved when confirmed", async () => {
    const { open, record, movement, balanceOf } = await setup();
    await open("Efectivo", "1000");
    await expect(record(movement.expense("Efectivo", "1500", TODAY), true)).resolves.toMatchObject({ replayed: false });
    expect(await balanceOf("Efectivo")).toBe("-500");
  });

  it("is not refused for leaving exactly zero", async () => {
    const { open, record, movement, balanceOf } = await setup();
    await open("Efectivo", "1000");
    await expect(record(movement.expense("Efectivo", "1000", TODAY))).resolves.toMatchObject({ replayed: false });
    expect(await balanceOf("Efectivo")).toBe("0");
  });

  it("is not refused when it raises a balance that stays below zero", async () => {
    const { open, record, movement, balanceOf } = await setup();
    await open("Efectivo", "1000");
    await record(movement.expense("Efectivo", "1500", TODAY), true);
    await expect(record(movement.income("Efectivo", "200", TODAY))).resolves.toMatchObject({ replayed: false });
    expect(await balanceOf("Efectivo")).toBe("-300");
  });

  it("asks again when it lowers a balance already below zero", async () => {
    const { open, record, movement, refused, short } = await setup();
    await open("Efectivo", "1000");
    await record(movement.expense("Efectivo", "1500", TODAY), true);
    expect(await refused(() => record(movement.expense("Efectivo", "100", TODAY)))).toEqual([short("Efectivo", "-500", "-600")]);
  });

  it("asks before annulling an income that was already spent", async () => {
    const { record, remove, movement, refused, short, balanceOf } = await setup();
    const income = await record(movement.income("Efectivo", "1000", "2026-03-05"));
    await record(movement.expense("Efectivo", "800", "2026-03-06"));
    expect(await refused(() => remove(income.operationId))).toEqual([short("Efectivo", "200", "-800")]);
    await expect(remove(income.operationId, { confirmed: true })).resolves.toMatchObject({ replayed: false });
    expect(await balanceOf("Efectivo")).toBe("-800");
  });

  it("does not ask for a correction that leaves the balance at zero or above", async () => {
    const { open, record, movement, balanceOf } = await setup();
    await open("Efectivo", "1000");
    const spent = await record(movement.expense("Efectivo", "900", "2026-03-05"));
    await expect(record(movement.expense("Efectivo", "950", "2026-03-05", { replaces: spent.operationId }))).resolves.toMatchObject({ replayed: false });
    expect(await balanceOf("Efectivo")).toBe("50");
  });

  it("asks for a correction that goes past zero, counted by its net effect", async () => {
    const { open, record, movement, refused, short, balanceOf } = await setup();
    await open("Efectivo", "1000");
    const spent = await record(movement.expense("Efectivo", "900", "2026-03-05"));
    const corrected = movement.expense("Efectivo", "1100", "2026-03-05", { replaces: spent.operationId });
    expect(await refused(() => record(corrected))).toEqual([short("Efectivo", "100", "-100")]);
    await expect(record(corrected, true)).resolves.toMatchObject({ replayed: false });
    expect(await balanceOf("Efectivo")).toBe("-100");
  });

  it("asks for today's balance when a scheduled expense is corrected to today", async () => {
    const { open, record, movement, refused, short } = await setup();
    await open("Efectivo", "1000");
    const scheduled = await record(movement.expense("Efectivo", "1500", "2026-04-01"), true);
    // Its reversal is dated 04-01 like the original, and as of that date nothing gets worse.
    expect(await refused(() => record(movement.expense("Efectivo", "1500", TODAY, { replaces: scheduled.operationId })))).toEqual([short("Efectivo", "1000", "-500")]);
  });

  it("lists both accounts when one correction leaves both short", async () => {
    const { open, record, movement, category, refused, short, balanceOf } = await setup();
    await open("Banco", "1000");
    const moved = await record(movement.move("Banco", "Efectivo", "500", "2026-03-05"));
    await record(movement.expense("Efectivo", "400", "2026-03-06"));
    const corrected = movement.expense("Banco", "1200", "2026-03-05", { replaces: moved.operationId, categoryId: category("Comida") });
    expect(await refused(() => record(corrected))).toEqual([short("Banco", "500", "-200"), short("Efectivo", "100", "-400")]);
    await record(corrected, true);
    expect([await balanceOf("Banco"), await balanceOf("Efectivo")]).toEqual(["-200", "-400"]);
  });

  it("asks for a transfer past zero", async () => {
    const { open, record, movement, refused, short } = await setup();
    await open("Banco", "100");
    expect(await refused(() => record(movement.move("Banco", "Efectivo", "150", TODAY)))).toEqual([short("Banco", "100", "-50")]);
  });

  it("asks for a conversion past zero", async () => {
    const { open, post, commands, refused, short } = await setup();
    await open("Banco", "1000");
    expect(await refused(() => post(commands.buyUsd("1200", "1", TODAY)))).toEqual([short("Banco", "1000", "-200")]);
  });

  it("asks for a downward adjustment past zero", async () => {
    const { open, post, commands, refused, short } = await setup();
    await open("Banco", "100");
    expect(await refused(() => post(commands.adjustment("DECREASE", "150", TODAY)))).toEqual([short("Banco", "100", "-50")]);
  });

  it("never asks about a card: its opening debt is saved", async () => {
    const { world, ledgerId, run, post } = await setup();
    const { accountId } = await createAccount(world.deps, { ledgerId, actor: OWNER, kind: "LIABILITY", name: "Tarjeta", subtype: "CARD", currency: "ARS", openedAt: "2026-01-01" });
    await expect(
      post({ type: "OPENING_BALANCE", accountId, amount: { currency: "ARS", amount: "20000" }, effectiveAt: at("2026-01-01"), description: "Deuda inicial" }),
    ).resolves.toMatchObject({ replayed: false });
    const owed = await run("read", async (tx) => (await tx.entries.all()).flatMap((e) => e.postings).filter((p) => p.accountId === accountId).map((p) => p.amount.toFixed()));
    expect(owed).toEqual(["-20000"]);
  });

  it("asks as of the date of a movement dated after a scheduled one", async () => {
    const { open, record, movement, refused, short } = await setup();
    await open("Efectivo", "1000");
    await record(movement.expense("Efectivo", "900", "2026-04-01"));
    expect(await refused(() => record(movement.expense("Efectivo", "200", "2026-04-15")))).toEqual([short("Efectivo", "100", "-100")]);
  });

  it("does not ask about a past dip between two dates when the balance today is fine", async () => {
    const { open, record, movement, balanceOf } = await setup();
    await open("Efectivo", "100");
    await record(movement.income("Efectivo", "1000", "2026-03-08"));
    await expect(record(movement.expense("Efectivo", "500", "2026-03-05"))).resolves.toMatchObject({ replayed: false });
    expect(await balanceOf("Efectivo")).toBe("600");
  });
});

describe("each way of writing", () => {
  async function held() {
    const base = await setup();
    await base.open("Banco", "1000");
    const spent = await base.post(base.commands.expense("900", "Comida", "2026-03-05"));
    return { ...base, spent };
  }

  it("postOperation asks, and saves when confirmed", async () => {
    const { post, commands, refused, short, balanceOf } = await held();
    const command = commands.expense("150", "Comida", "2026-03-06");
    expect(await refused(() => post(command))).toEqual([short("Banco", "100", "-50")]);
    await expect(post(command, true)).resolves.toMatchObject({ replayed: false });
    expect(await balanceOf("Banco")).toBe("-50");
  });

  it("reverseOperation asks, and saves when confirmed", async () => {
    const { record, movement, reverse, refused, short, balanceOf } = await held();
    const income = await record(movement.income("Efectivo", "1000", "2026-03-05"));
    await record(movement.expense("Efectivo", "800", "2026-03-06"));
    expect(await refused(() => reverse(income.operationId))).toEqual([short("Efectivo", "200", "-800")]);
    await expect(reverse(income.operationId, { confirmed: true })).resolves.toMatchObject({ replayed: false });
    expect(await balanceOf("Efectivo")).toBe("-800");
  });

  it("correctOperation asks, and saves when confirmed", async () => {
    const { spent, commands, correct, refused, short, balanceOf } = await held();
    const replacement = commands.expense("1100", "Comida", "2026-03-05");
    expect(await refused(() => correct(spent.operationId, replacement))).toEqual([short("Banco", "100", "-100")]);
    await expect(correct(spent.operationId, replacement, true)).resolves.toMatchObject({ replayed: false });
    expect(await balanceOf("Banco")).toBe("-100");
  });
});

describe("a clock that moves while the request runs", () => {
  /** Banco holds 400: 1000 less 600 spent on 03-05, which is then locked, so undoing it is dated at "now". */
  async function locked() {
    const base = await setup({ moving: true });
    await base.open("Banco", "1000");
    const spent = await base.post(base.commands.expense("600", "Comida", "2026-03-05"));
    await base.run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-07" }));
    /** What Banco reads a while later, once the clock is past every instant the write was dated at. */
    const balanceLater = () => {
      base.world.clock.set(new Date("2026-03-10T15:01:00.000Z"));
      return base.balanceOf("Banco");
    };
    return { ...base, spent, balanceLater };
  }

  it("does not ask when only the note of a locked expense is corrected", async () => {
    const { spent, commands, correct, balanceLater } = await locked();
    const replacement = commands.expense("600", "Comida", "2026-03-05", { description: "with a note" });
    await expect(correct(spent.operationId, replacement, undefined, true)).resolves.toMatchObject({ replayed: false });
    expect(await balanceLater()).toBe("400");
  });

  it("asks by the net effect of correcting a locked expense", async () => {
    const { spent, commands, correct, refused, short } = await locked();
    const replacement = commands.expense("1100", "Comida", "2026-03-05");
    expect(await refused(() => correct(spent.operationId, replacement, undefined, true))).toEqual([short("Banco", "400", "-100")]);
  });

  it("does not ask when a locked movement is moved to an open date", async () => {
    const { spent, record, movement, balanceLater } = await locked();
    await expect(record(movement.expense("Banco", "600", "2026-03-09", { replaces: spent.operationId }))).resolves.toMatchObject({ replayed: false });
    expect(await balanceLater()).toBe("400");
  });

  it("asks by the net effect of editing a locked movement", async () => {
    const { spent, record, movement, refused, short } = await locked();
    const edited = movement.expense("Banco", "1100", "2026-03-09", { replaces: spent.operationId });
    expect(await refused(() => record(edited))).toEqual([short("Banco", "400", "-100")]);
  });
});

describe("resending a confirmed request without the confirmation", () => {
  it("replays a new movement", async () => {
    const { open, record, movement, books } = await setup();
    await open("Efectivo", "1000");
    const expense = movement.expense("Efectivo", "1500", TODAY, { idempotencyKey: "lunch" });
    const first = await record(expense, true);
    const saved = await books();
    await expect(record(expense)).resolves.toMatchObject({ operationId: first.operationId, replayed: true });
    expect(await books()).toEqual(saved);
    expect(saved.entries).toBe(2); // the opening balance and the expense, once
  });

  it("replays an edit of a movement", async () => {
    const { open, record, movement, books } = await setup();
    await open("Efectivo", "1000");
    const spent = await record(movement.expense("Efectivo", "900", TODAY));
    const edit = movement.expense("Efectivo", "1100", TODAY, { replaces: spent.operationId });
    const first = await record(edit, true);
    const saved = await books();
    await expect(record(edit)).resolves.toMatchObject({ operationId: first.operationId, replayed: true });
    expect(await books()).toEqual(saved);
  });

  it("replays a posted operation", async () => {
    const { open, post, commands, books } = await setup();
    await open("Banco", "1000");
    const command = commands.expense("1500", "Comida", TODAY, { idempotencyKey: "lunch" });
    const first = await post(command, true);
    const saved = await books();
    await expect(post(command)).resolves.toMatchObject({ operationId: first.operationId, replayed: true });
    expect(await books()).toEqual(saved);
  });

  it("replays an annulment, by either door", async () => {
    const { record, remove, reverse, movement, books } = await setup();
    const salary = await record(movement.income("Efectivo", "1000", "2026-03-05"));
    const gift = await record(movement.income("Banco", "1000", "2026-03-05"));
    await record(movement.expense("Efectivo", "800", "2026-03-06"));
    await record(movement.expense("Banco", "800", "2026-03-06"));
    const removed = await remove(salary.operationId, { idempotencyKey: "undo-salary", confirmed: true });
    const reversed = await reverse(gift.operationId, { idempotencyKey: "undo-gift", confirmed: true });
    const saved = await books();
    await expect(remove(salary.operationId, { idempotencyKey: "undo-salary" })).resolves.toEqual({ ...removed, replayed: true });
    await expect(reverse(gift.operationId, { idempotencyKey: "undo-gift" })).resolves.toEqual({ ...reversed, replayed: true });
    expect(await books()).toEqual(saved);
  });

  it("replays a correction", async () => {
    const { open, post, commands, correct, books } = await setup();
    await open("Banco", "1000");
    const spent = await post(commands.expense("900", "Comida", "2026-03-05"));
    const replacement = commands.expense("1100", "Comida", "2026-03-05", { idempotencyKey: "fix" });
    const first = await correct(spent.operationId, replacement, true);
    const saved = await books();
    await expect(correct(spent.operationId, replacement)).resolves.toEqual({ ...first, replayed: true });
    expect(await books()).toEqual(saved);
  });
});
