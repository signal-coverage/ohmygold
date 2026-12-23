import { describe, expect, it } from "vitest";
import { commandSchema, emptyValues } from "@/components/OperationForm/utils";
import type { Book, OperationType } from "@/components/OperationForm/types";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { getJournal } from "@/server/application/use-cases/get-journal";
import { listAccounts } from "@/server/application/use-cases/list-accounts";
import { originalValues } from "./utils";

type World = Awaited<ReturnType<typeof setupPostingWorld>>;

/** Records `command` with the real use cases, reads it back from the journal and builds the form's command from that. */
async function roundTrip(prepare: (world: World) => Promise<Record<string, unknown>>) {
  const base = await setupPostingWorld();
  const command = await prepare(base);
  await base.post(command);
  const accounts = await listAccounts(base.world.deps, { ledgerId: base.ledgerId, actor: OWNER });
  const [item] = (await getJournal(base.world.deps, { ledgerId: base.ledgerId, actor: OWNER })).items;
  const original = originalValues(item!, accounts, { functional: "ARS" });
  if (original === undefined) return { command, rebuilt: undefined };
  const book: Book = {
    accounts,
    currencies: [
      { code: "ARS", scale: 2 },
      { code: "USDC", scale: 6 },
      { code: "USD", scale: 2 },
    ],
    functional: { code: "ARS", scale: 2 },
    originalAt: item!.effectiveAt,
  };
  // What the journal does not tell is left for the person to type.
  const typed = { ...emptyValues(book), ...original.values, reason: "found cash", ...(original.values.overrideBase && { overrideReason: "typed again" }) };
  const rebuilt = commandSchema(original.type as OperationType, book).parse(typed);
  return { command, rebuilt: { ...rebuilt, idempotencyKey: command.idempotencyKey }, original };
}
const fund = async (world: World) => void (await world.post(world.commands.income({ effectiveAt: "2026-03-10T11:00:00.000Z" })));
const usdc = (amount: string) => ({ currency: "USDC", amount });
const ars = (amount: string) => ({ currency: "ARS", amount });
/** 4 USDC for 3.9 USD in a ledger kept in ARS. */
async function swap(w: World, over: Record<string, unknown> = {}) {
  await fund(w);
  const dollars = await w.run("write", (tx) => tx.accounts.create({ id: crypto.randomUUID(), kind: "ASSET", name: "Dollars", subtype: "BANK", currency: "USD", openedAt: "2026-01-01" }));
  return w.commands.conversion({ fromAccountId: w.ids.bank, toAccountId: dollars.id, from: usdc("4"), to: { currency: "USD", amount: "3.9" }, ...over });
}

describe("originalValues", () => {
  it.each<[string, (world: World) => Promise<Record<string, unknown>>]>([
    ["income in a foreign currency", async (w) => w.commands.income()],
    ["expense", async (w) => w.commands.expenseArs("12.5")],
    [
      "expense that realized a gain",
      async (w) => {
        await fund(w);
        return w.commands.expenseUsdc("3", { rateOverrides: [{ base: "USDC", quote: "ARS", rate: "1500", reason: "typed again" }] });
      },
    ],
    [
      "expense that realized a loss",
      async (w) => {
        await fund(w);
        return w.commands.expenseUsdc("3", { rateOverrides: [{ base: "USDC", quote: "ARS", rate: "900", reason: "typed again" }] });
      },
    ],
    ["transfer", async (w) => w.commands.transfer()],
    ["transfer with a fee", async (w) => w.commands.transfer({ fee: { amount: ars("2"), expenseAccountId: w.ids.food } })],
    ["conversion into a foreign currency", async (w) => w.commands.conversion()],
    [
      "conversion out of a foreign currency with a fee",
      async (w) => {
        await fund(w);
        return w.commands.conversion({ fromAccountId: w.ids.bank, toAccountId: w.ids.cash, from: usdc("4"), to: ars("5200"), fee: { amount: usdc("1"), expenseAccountId: w.ids.food } });
      },
    ],
    ["conversion between two foreign currencies valued from the table", (w) => swap(w)],
    ["opening balance", async (w) => w.commands.opening()],
    ["foreign opening balance with its cost", async (w) => w.commands.opening({ accountId: w.ids.bank, amount: usdc("7"), cost: { kind: "EXPLICIT", functional: ars("8000") } })],
    ["foreign opening balance at market", async (w) => w.commands.opening({ accountId: w.ids.bank, amount: usdc("7"), cost: { kind: "ASSUMED_AT_MARKET" } })],
    ["adjustment up", async (w) => w.commands.adjustment()],
    ["adjustment down", async (w) => w.commands.adjustment({ direction: "DECREASE" })],
    [
      "amounts and a rate whose three decimals read as thousands if pre-filled with a point",
      async (w) => {
        await fund(w);
        return w.commands.expenseUsdc("1.234", { rateOverrides: [{ base: "USDC", quote: "ARS", rate: "1500.125", reason: "typed again" }] });
      },
    ],
  ])("gives back the command of: %s", async (_name, prepare) => {
    const { command, rebuilt } = await roundTrip(prepare);
    expect(rebuilt).toEqual(command);
  });

  it("fills the fields with a decimal comma and no grouping", async () => {
    const { original } = await roundTrip(async (w) => w.commands.expenseArs("1234.5"));
    expect(original!.values).toMatchObject({ amount: "1234,5" });
  });

  it("never states the value of a conversion between two foreign currencies by itself, but tells what the books say", async () => {
    const stated = await roundTrip((w) => swap(w, { executedFunctional: ars("5000") }));
    expect(stated.rebuilt).not.toHaveProperty("executedFunctional");
    expect(stated.original).toMatchObject({ bookedValue: "5000" });
    // 4 USDC at 1200: the journal shows both cases alike.
    const fromTable = await roundTrip((w) => swap(w));
    expect(fromTable.original).toMatchObject({ bookedValue: "4800" });
  });

  it("refuses an operation with several lines, which the form cannot hold", async () => {
    const split = await roundTrip(async (w) =>
      w.commands.expenseArs("1", {
        lines: [
          { accountId: w.ids.food, amount: ars("1") },
          { accountId: w.ids.food, amount: ars("2") },
        ],
      }),
    );
    expect(split.rebuilt).toBeUndefined();
    const withheld = await roundTrip(async (w) => w.commands.income({ deductionLines: [{ accountId: w.ids.food, amount: usdc("1") }] }));
    expect(withheld.rebuilt).toBeUndefined();
  });
});
