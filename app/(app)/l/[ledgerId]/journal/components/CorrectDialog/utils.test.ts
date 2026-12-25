import { describe, expect, it } from "vitest";
import { commandSchema, emptyValues } from "@/components/OperationForm/utils";
import type { Book, OperationType } from "@/components/OperationForm/types";
import { isCategoryType } from "@/server/application/categories/consts";
import { SYSTEM_KEYS } from "@/server/application/system-keys";
import { OWNER, SEEDED } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { createCategory } from "@/server/application/use-cases/create-category";
import { getJournal } from "@/server/application/use-cases/get-journal";
import { listAccounts } from "@/server/application/use-cases/list-accounts";
import { listCategories } from "@/server/application/use-cases/list-categories";
import { postOperation } from "@/server/application/use-cases/post-operation";
import { originalValues } from "./utils";

type World = Awaited<ReturnType<typeof setupPostingWorld>>;

/** `command` as it is recorded now: its one line on the account that takes spending or income. */
async function onBooksAccount({ run }: World, command: Record<string, unknown>) {
  const field = command.type === "EXPENSE" ? "lines" : command.type === "INCOME" ? "incomeLines" : undefined;
  if (field === undefined) return command;
  const keys = await run("read", (tx) => tx.accounts.systemKeys());
  const accountId = keys.get(command.type === "EXPENSE" ? SYSTEM_KEYS.expenses : SYSTEM_KEYS.income)!;
  return { ...command, [field]: (command[field] as object[]).map((line) => ({ ...line, accountId })) };
}

/** Records `command` with the real use cases, reads it back from the journal and builds the form's command from that. */
async function roundTrip(prepare: (world: World) => Promise<Record<string, unknown>>) {
  const base = await setupPostingWorld();
  const command = await onBooksAccount(base, await prepare(base));
  const at = { ledgerId: base.ledgerId, actor: OWNER };
  const type = String(command.type);
  const categoryId = isCategoryType(type) ? (await createCategory(base.world.deps, { ...at, type, name: "Filed", icon: "other", colour: "neutral" })).id : undefined;
  await postOperation(base.world.deps, { ...at, command, ...(categoryId !== undefined && { categoryId }) });
  const accounts = await listAccounts(base.world.deps, at);
  const categories = await listCategories(base.world.deps, at);
  const [item] = (await getJournal(base.world.deps, at)).items;
  const original = originalValues(item!, accounts, { functional: "ARS" });
  const recorded = { command, categoryId, item: item!, accounts };
  if (original === undefined) return { ...recorded, rebuilt: undefined, original: undefined, filedUnder: undefined };
  const book: Book = {
    accounts,
    categories,
    currencies: [
      { code: "ARS", scale: 2 },
      { code: "USDC", scale: 6 },
      { code: "USD", scale: 2 },
    ],
    functional: { code: "ARS", scale: 2 },
    originalAt: item!.effectiveAt,
  };
  // What the journal does not tell is left for the person to type.
  const typed = { ...emptyValues(), ...original.values, reason: "found cash", ...(original.values.overrideBase && { overrideReason: "typed again" }) };
  const built = commandSchema(original.type as OperationType, book).parse(typed);
  return { ...recorded, rebuilt: { ...built.command, idempotencyKey: command.idempotencyKey }, original, filedUnder: built.categoryId };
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
    ["conversion into a foreign currency", async (w) => w.commands.conversion()],
    [
      "conversion out of a foreign currency",
      async (w) => {
        await fund(w);
        return w.commands.conversion({ fromAccountId: w.ids.bank, toAccountId: w.ids.cash, from: usdc("4"), to: ars("5200") });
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
    const { command, rebuilt, categoryId, filedUnder } = await roundTrip(prepare);
    expect(rebuilt).toEqual(command);
    expect(filedUnder).toBe(categoryId);
  });

  it("starts from the category the journal says, and from none when it says none", async () => {
    const { item, accounts, categoryId } = await roundTrip(async (w) => w.commands.expenseArs("12.5"));
    expect(originalValues(item, accounts, { functional: "ARS" })!.values.categoryId).toBe(categoryId);
    const { category: _category, ...unlabelled } = item;
    void _category;
    expect(originalValues(unlabelled, accounts, { functional: "ARS" })!.values.categoryId).toBeNull();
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

  it.each([
    ["expense", SYSTEM_KEYS.expenses, SEEDED.food, async (w: World) => w.commands.expenseArs("1")],
    ["income", SYSTEM_KEYS.income, SEEDED.salary, async (w: World) => w.commands.income()],
  ])("refuses an %s on an account of one's own, which saving would move to the books' account", async (_name, key, ownName, build) => {
    const { item, accounts } = await roundTrip(build);
    const books = accounts.find((a) => a.systemKey === key)!;
    const own = accounts.find((a) => a.name === ownName)!;
    const postings = item.postings.map((p) => (p.accountId === books.id ? { ...p, accountId: own.id } : p));
    expect(postings).not.toEqual(item.postings);
    expect(originalValues({ ...item, postings }, accounts, { functional: "ARS" })).toBeUndefined();
  });

  it("refuses an operation with several lines, which the form cannot hold", async () => {
    // Nothing writes one any more, so it is made from a recorded one.
    const withAnotherCategoryLine = async (prepare: (world: World) => Promise<Record<string, unknown>>) => {
      const { item, accounts } = await roundTrip(prepare);
      const food = accounts.find((a) => a.name === SEEDED.food)!;
      const split = { ...item, postings: [...item.postings, { ...item.postings[0]!, accountId: food.id }] };
      return originalValues(split, accounts, { functional: "ARS" });
    };
    expect(await withAnotherCategoryLine(async (w) => w.commands.expenseArs("1"))).toBeUndefined();
    // An income with something withheld from it shows an expense beside its line.
    expect(await withAnotherCategoryLine(async (w) => w.commands.income())).toBeUndefined();
  });
});
