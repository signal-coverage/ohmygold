import { describe, expect, it } from "vitest";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupWalletWorld, walletCommands } from "@/server/application/testing/wallet-world";
import { getLedgerOverview } from "@/server/application/use-cases/get-ledger-overview";

describe("getLedgerOverview", () => {
  it("lists the currencies FIAT first, the most moved first in each, and the rest by code", async () => {
    const wallet = await setupWalletWorld();
    const commands = walletCommands(wallet);
    await wallet.post(commands.openingUsd("100", "100000"));
    await wallet.post(commands.expenseUsd("10", "Ocio", "2026-03-04"));
    await wallet.post(commands.expenseUsd("5", "Ocio", "2026-03-05"));
    await wallet.post(commands.expense("250", "Comida", "2026-03-06"));

    const { currencies } = await getLedgerOverview(wallet.world.deps, { ledgerId: wallet.ledgerId, actor: OWNER });

    expect(currencies.map((c) => c.code)).toEqual(["USD", "ARS", "BRL", "EUR", "BTC", "ETH", "USDC", "USDT"]);
  });
});
