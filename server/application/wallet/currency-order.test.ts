import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupWalletWorld, walletCommands } from "@/server/application/testing/wallet-world";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";
import { movementsByCurrency, orderByUse } from "@/server/application/wallet/currency-order";

async function setup() {
  const wallet = await setupWalletWorld();
  const commands = walletCommands(wallet);
  const base = { ledgerId: wallet.ledgerId, actor: OWNER };
  const movements = async () => Object.fromEntries(movementsByCurrency(await wallet.run("read", (tx) => tx.entries.all())));
  return { ...wallet, commands, base, movements };
}

describe("orderByUse", () => {
  const currencies = [
    { code: "BTC", kind: "CRYPTO" as const },
    { code: "EUR", kind: "FIAT" as const },
    { code: "USDC", kind: "CRYPTO" as const },
    { code: "USD", kind: "FIAT" as const },
    { code: "ARS", kind: "FIAT" as const },
  ];

  it("lists FIAT before CRYPTO, the most moved first in each, and ties by code", () => {
    const ordered = orderByUse(currencies, new Map([["USDC", 9], ["USD", 5], ["BTC", 1]]));

    expect(ordered.map((c) => c.code)).toEqual(["USD", "ARS", "EUR", "USDC", "BTC"]);
  });

  it("leaves the list it was given as it was", () => {
    orderByUse(currencies, new Map());

    expect(currencies.map((c) => c.code)).toEqual(["BTC", "EUR", "USDC", "USD", "ARS"]);
  });
});

describe("movementsByCurrency", () => {
  it("counts a conversion once for each side", async () => {
    const { post, commands, movements } = await setup();
    await post(commands.opening("Banco", "1000"));
    const before = await movements();

    await post(commands.buyUsd("1000", "1", "2026-03-02"));

    expect(before).toEqual({ ARS: 1 });
    expect(await movements()).toEqual({ ARS: 2, USD: 1 });
  });

  it("counts neither an annulled movement nor its reversal", async () => {
    const { world, post, commands, base, movements } = await setup();
    const expense = await post(commands.expense("250", "Comida", "2026-03-05"));

    await reverseOperation(world.deps, { ...base, operationId: expense.operationId, idempotencyKey: randomUUID(), reason: "wrong" });

    expect(await movements()).toEqual({});
  });

  it("counts a corrected movement once", async () => {
    const { world, post, commands, base, movements } = await setup();
    const expense = await post(commands.expense("250", "Comida", "2026-03-05"));
    const { categoryId, ...replacement } = commands.expense("200", "Comida", "2026-03-05");

    await correctOperation(world.deps, {
      ...base,
      operationId: expense.operationId,
      reason: "wrong amount",
      replacement: { ...replacement, idempotencyKey: randomUUID() },
      categoryId,
    });

    expect(await movements()).toEqual({ ARS: 1 });
  });
});
