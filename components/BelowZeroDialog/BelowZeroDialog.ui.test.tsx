import { screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BelowZeroDialog } from "@/components/BelowZeroDialog";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { quickUser } from "@/lib/testing/user";

const TITLE = "El saldo quedaría en negativo";
const ACCOUNTS = [
  { accountId: "a", name: "Banco", currency: "ARS", current: "1000", resulting: "-500" },
  { accountId: "b", name: "Caja dólares", currency: "USD", current: "0", resulting: "-20.5" },
];

const prompt = () => ({ accounts: ACCOUNTS, confirm: vi.fn(async () => {}), cancel: vi.fn() });

describe("BelowZeroDialog", () => {
  afterEach(() => vi.restoreAllMocks());

  it("goes on naming the accounts while it closes", async () => {
    function Answered() {
      const [belowZero, setBelowZero] = useState<ReturnType<typeof prompt> | undefined>(prompt);
      return <BelowZeroDialog belowZero={belowZero && { ...belowZero, cancel: () => setBelowZero(undefined) }} />;
    }
    await renderInLedger(<Answered />);
    const cancel = await screen.findByRole("button", { name: "Cancelar" });
    // An exit animation that never ends: the dialog stays on screen, closing.
    const exit = { playState: "running", finished: new Promise<never>(() => {}) } as unknown as Animation;
    vi.spyOn(Element.prototype, "getAnimations").mockReturnValue([exit]);
    await quickUser().click(cancel);
    expect(within(screen.getByRole("dialog", { name: TITLE })).getAllByRole("listitem")).toHaveLength(2);
  });

  it("shows nothing when there is nothing to confirm", async () => {
    await renderInLedger(<BelowZeroDialog />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("names each account with what it holds now and what it would hold", async () => {
    await renderInLedger(<BelowZeroDialog belowZero={prompt()} />);
    const dialog = await screen.findByRole("dialog", { name: TITLE });
    const [bank, cash] = within(dialog).getAllByRole("listitem");
    expect(bank).toHaveTextContent(/^BancoSaldo actual1\.000,00 ARSSaldo resultante-500,00 ARS$/);
    expect(cash).toHaveTextContent(/^Caja dólaresSaldo actual0,00 USDSaldo resultante-20,50 USD$/);
  });

  it("starts on Cancelar and answers with what was pressed", async () => {
    const belowZero = prompt();
    await renderInLedger(<BelowZeroDialog belowZero={belowZero} />);
    const cancel = await screen.findByRole("button", { name: "Cancelar" });
    await waitFor(() => expect(cancel).toHaveFocus());
    await quickUser().click(cancel);
    expect(belowZero.cancel).toHaveBeenCalledTimes(1);
    expect(belowZero.confirm).not.toHaveBeenCalled();
    await quickUser().click(screen.getByRole("button", { name: "Registrar igual" }));
    expect(belowZero.confirm).toHaveBeenCalledTimes(1);
  });

  it("takes its close button as a cancel", async () => {
    const belowZero = prompt();
    await renderInLedger(<BelowZeroDialog belowZero={belowZero} />);
    await quickUser().click(await screen.findByRole("button", { name: "Cerrar" }));
    expect(belowZero.cancel).toHaveBeenCalledTimes(1);
    expect(belowZero.confirm).not.toHaveBeenCalled();
  });
});
