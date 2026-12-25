import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { IncompleteBanner } from "@/components/IncompleteBanner";
import { ACCOUNTS, BANK_USD } from "@/lib/testing/accounts";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { NOW, partialNetWorth } from "@/lib/testing/reports";

const setup = (unvalued = partialNetWorth().unvalued, ledger = {}) =>
  renderInLedger(<IncompleteBanner unvalued={unvalued} into={["ARS"]} />, { "account.list": () => ACCOUNTS }, ledger);

describe("IncompleteBanner", () => {
  it("says when the rate is there but too old", async () => {
    await setup([{ accountId: BANK_USD.id, currency: "USD", at: NOW, reason: "RATE_STALE" }]);
    expect(await screen.findByText("Dollars (USD): el último tipo de cambio USD/ARS es demasiado antiguo para el 23 dic 2026, 15:00.")).toBeInTheDocument();
  });

  it("does not send a viewer to a form they cannot use", async () => {
    await setup(undefined, { role: "VIEWER" });
    expect(await screen.findByRole("button", { name: "Agregar tipo de cambio USD/ARS" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("link", { name: "Agregar tipo de cambio USD/ARS" })).not.toBeInTheDocument();
  });
});
