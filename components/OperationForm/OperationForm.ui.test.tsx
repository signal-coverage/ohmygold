import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OperationForm } from "@/components/OperationForm";
import { ACCOUNTS, BANK_ARS } from "@/lib/testing/accounts";
import { CATEGORIES, GROCERIES, PHARMACY } from "@/lib/testing/categories";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { choose, quickUser } from "@/lib/testing/user";

const ORIGINAL = {
  effectiveAt: "2026-12-01T13:00:00.000Z",
  values: { at: { date: "2026-12-01", time: "13:00" }, description: "Lunch", accountId: BANK_ARS.id, categoryId: PHARMACY.id, amount: "100" },
};

async function correct(change: () => Promise<unknown>) {
  const onSubmit = vi.fn(async () => {});
  await renderInLedger(<OperationForm type="EXPENSE" accounts={ACCOUNTS} categories={CATEGORIES} original={ORIGINAL} submitLabel="Guardar" onSubmit={onSubmit} />);
  await change();
  await quickUser().click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  return (onSubmit.mock.calls[0] as unknown[])[1];
}

describe("OperationForm", () => {
  it("says when the category is all that was changed", async () => {
    expect(await correct(() => choose("Categoría", "Groceries"))).toEqual({ categoryId: GROCERIES.id, onlyCategory: true });
  });

  it("says otherwise when something else changed too", async () => {
    const extra = await correct(async () => {
      await choose("Categoría", "Groceries");
      await quickUser().type(screen.getByLabelText("Importe (ARS)"), "0");
    });
    expect(extra).toEqual({ categoryId: GROCERIES.id, onlyCategory: false });
  });
});
