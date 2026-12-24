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

/** Saves the original after a change, and tells what the form asked of its caller. */
async function correct(change: () => Promise<unknown>, { canRelabel = true } = {}) {
  const onSubmit = vi.fn(async () => {});
  const onRelabel = vi.fn(async () => {});
  const validateHeader = vi.fn(() => true);
  await renderInLedger(
    <OperationForm
      type="EXPENSE"
      accounts={ACCOUNTS}
      categories={CATEGORIES}
      original={ORIGINAL}
      submitLabel="Guardar"
      onSubmit={onSubmit}
      validateHeader={validateHeader}
      {...(canRelabel && { onRelabel })}
    />,
  );
  await change();
  await quickUser().click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => expect(onSubmit.mock.calls.length + onRelabel.mock.calls.length).toBe(1));
  return { onSubmit, onRelabel, validateHeader };
}

describe("OperationForm", () => {
  it("only relabels when the category is all that was changed, without checking the caller's fields", async () => {
    const { onSubmit, onRelabel, validateHeader } = await correct(() => choose("Categoría", "Groceries"));
    expect(onRelabel).toHaveBeenCalledWith(GROCERIES.id);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(validateHeader).not.toHaveBeenCalled();
  });

  it("tells its caller, and renames its button, while saving would only relabel", async () => {
    await renderInLedger(
      <OperationForm
        type="EXPENSE"
        accounts={ACCOUNTS}
        categories={CATEGORIES}
        original={ORIGINAL}
        submitLabel="Guardar"
        relabelSubmitLabel="Guardar categoría"
        onSubmit={async () => {}}
        onRelabel={async () => {}}
        header={(isRelabel) => <p>{isRelabel ? "Relabelling" : "Correcting"}</p>}
      />,
    );
    expect(screen.getByText("Correcting")).toBeInTheDocument();
    await choose("Categoría", "Groceries");
    expect(screen.getByText("Relabelling")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar categoría" })).toBeInTheDocument();
    await quickUser().type(screen.getByLabelText("Importe (ARS)"), "0");
    expect(screen.getByText("Correcting")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar" })).toBeInTheDocument();
  });

  it("records the operation when something else changed too", async () => {
    const { onSubmit, onRelabel, validateHeader } = await correct(async () => {
      await choose("Categoría", "Groceries");
      await quickUser().type(screen.getByLabelText("Importe (ARS)"), "0");
    });
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ type: "EXPENSE" }), { categoryId: GROCERIES.id });
    expect(onRelabel).not.toHaveBeenCalled();
    expect(validateHeader).toHaveBeenCalled();
  });

  it("records the operation for a caller that takes no relabel", async () => {
    const { onSubmit, validateHeader } = await correct(() => choose("Categoría", "Groceries"), { canRelabel: false });
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ type: "EXPENSE" }), { categoryId: GROCERIES.id });
    expect(validateHeader).toHaveBeenCalled();
  });
});
