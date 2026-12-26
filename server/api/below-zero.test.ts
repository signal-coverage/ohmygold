import { describe, expect, it } from "vitest";
import { createTrpcHandler } from "@/server/api/http";
import { setupWalletWorld, walletCommands } from "@/server/application/testing/wallet-world";

/** A wallet with 100 pesos in Banco, reached over HTTP as the app reaches it: the error's data is only there. */
async function setup() {
  const wallet = await setupWalletWorld();
  const { world, ledgerId, id, category, post, overview } = wallet;
  const commands = walletCommands(wallet);
  await post(commands.opening("Banco", "100"));
  const handler = createTrpcHandler({ resolveUserId: async () => "u1", deps: world.deps });

  const call = async (procedure: string, input: Record<string, unknown>) => {
    const response = await handler(
      new Request(`http://localhost/api/trpc/${procedure}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ledgerId, ...input }) }),
    );
    return { status: response.status, body: (await response.json()) as { result?: { data: Record<string, unknown> }; error?: { data: Record<string, unknown> } } };
  };
  const balanceOf = async (account: string) => (await overview()).accounts.find((a) => a.accountId === id(account))!.balance;
  /** `procedure` refuses, saying which account and by how much; the same request marked as confirmed goes through. */
  const asksFirst = async (procedure: string, input: Record<string, unknown>, account: string, current: string, resulting: string) => {
    const refusal = await call(procedure, input);
    expect(refusal.status).toBe(422);
    expect(refusal.body.error?.data).toMatchObject({
      appCode: "BALANCE_BELOW_ZERO",
      belowZero: [{ accountId: id(account), name: account, currency: "ARS", current, resulting }],
    });
    const confirmed = await call(procedure, { ...input, confirmed: true });
    expect(confirmed.status).toBe(200);
    expect(await balanceOf(account)).toBe(resulting);
  };
  const expense = (amount: string) => {
    const { categoryId, ...command } = commands.expense(amount, "Comida", "2026-03-05");
    return { categoryId, command: { idempotencyKey: crypto.randomUUID(), ...command } };
  };
  const movement = (amount: string) => ({
    kind: "EXPENSE",
    idempotencyKey: crypto.randomUUID(),
    accountId: id("Banco"),
    categoryId: category("Comida"),
    amount,
    at: "2026-03-05T12:00:00.000Z",
    note: "",
  });
  /** An income into Efectivo, mostly spent since. */
  const spentIncome = async () => {
    const { categoryId, ...income } = commands.income("1000", "2026-03-05", { assetAccountId: id("Efectivo") });
    const { operationId } = await post({ ...income, categoryId });
    await post(commands.expense("800", "Comida", "2026-03-06", { assetAccountId: id("Efectivo") }));
    return operationId;
  };
  return { ...wallet, call, asksFirst, expense, movement, spentIncome };
}

describe("a refusal for going below zero, over HTTP", () => {
  it("carries the accounts and the code, for operation.post", async () => {
    const { asksFirst, expense } = await setup();
    await asksFirst("operation.post", expense("150"), "Banco", "100", "-50");
  });

  it("carries them for wallet.record", async () => {
    const { asksFirst, movement } = await setup();
    await asksFirst("wallet.record", { movement: movement("150") }, "Banco", "100", "-50");
  });

  it("carries them for operation.correct", async () => {
    const { asksFirst, expense, call } = await setup();
    const spent = await call("operation.post", expense("90"));
    const { categoryId, command } = expense("150");
    const input = { operationId: spent.body.result!.data.operationId, reason: "wrong amount", replacement: command, categoryId };
    await asksFirst("operation.correct", input, "Banco", "10", "-50");
  });

  it("carries them for operation.reverse", async () => {
    const { asksFirst, spentIncome } = await setup();
    const operationId = await spentIncome();
    await asksFirst("operation.reverse", { operationId, idempotencyKey: "undo", reason: "never happened" }, "Efectivo", "200", "-800");
  });

  it("carries them for wallet.remove", async () => {
    const { asksFirst, spentIncome } = await setup();
    const operationId = await spentIncome();
    await asksFirst("wallet.remove", { operationId, idempotencyKey: "undo" }, "Efectivo", "200", "-800");
  });

  it("is absent from any other refusal", async () => {
    const { call } = await setup();
    const { status, body } = await call("wallet.remove", { operationId: crypto.randomUUID(), idempotencyKey: "undo" });
    expect(status).toBe(404);
    expect(body.error?.data.appCode).toBe("OPERATION_NOT_FOUND");
    expect(body.error?.data).not.toHaveProperty("belowZero");
  });
});
