import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useRefreshBooks } from "@/lib/ledger/refresh";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { renderWithApi } from "@/lib/testing/renderWithApi";
import { overview } from "@/lib/testing/wallet";
import { trpc } from "@/lib/trpc/client";

function Probe() {
  const { data } = trpc.wallet.overview.useQuery({ ledgerId: LEDGER_A });
  const categories = trpc.category.list.useQuery({ ledgerId: LEDGER_A });
  const refresh = useRefreshBooks();
  return (
    <>
      <p>{data?.month}</p>
      <p>{categories.data?.map((category) => category.name).join()}</p>
      <button onClick={refresh}>Refresh</button>
    </>
  );
}

describe("useRefreshBooks", () => {
  it("reads the wallet home again", async () => {
    let month = "2026-12";
    const { calls } = renderWithApi(<Probe />, { "wallet.overview": () => overview({ month }), "category.list": () => [] });
    await screen.findByText("2026-12");
    month = "2027-01";
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(screen.getByText("2027-01")).toBeInTheDocument());
    expect(calls.filter((call) => call.path === "wallet.overview")).toHaveLength(2);
  });

  it("reads the categories again, with their movement counts", async () => {
    let name = "Comida";
    renderWithApi(<Probe />, {
      "wallet.overview": () => overview(),
      "category.list": () => [{ id: "c1", type: "EXPENSE", name, icon: "food", colour: "orange", movements: 0 }],
    });
    await screen.findByText("Comida");
    name = "Mascotas";
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(screen.getByText("Mascotas")).toBeInTheDocument());
  });
});
