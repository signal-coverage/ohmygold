import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OperationForm } from "@/components/OperationForm";
import { ACCOUNTS, BANK_ARS } from "@/lib/testing/accounts";
import { CATEGORIES, GROCERIES, PHARMACY } from "@/lib/testing/categories";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { apiError } from "@/lib/testing/renderWithApi";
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
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ type: "EXPENSE" }), { categoryId: GROCERIES.id, confirmed: false });
    expect(onRelabel).not.toHaveBeenCalled();
    expect(validateHeader).toHaveBeenCalled();
  });

  it("records the operation for a caller that takes no relabel", async () => {
    const { onSubmit, validateHeader } = await correct(() => choose("Categoría", "Groceries"), { canRelabel: false });
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ type: "EXPENSE" }), { categoryId: GROCERIES.id, confirmed: false });
    expect(validateHeader).toHaveBeenCalled();
  });

  it("asks before going below zero, and on «Registrar igual» hands its caller the same command, confirmed", async () => {
    const refusal = apiError("raw server text", {
      code: "UNPROCESSABLE_CONTENT",
      appCode: "BALANCE_BELOW_ZERO",
      belowZero: [{ accountId: BANK_ARS.id, name: "Bank", currency: "ARS", current: "50", resulting: "-50" }],
    });
    const onSubmit = vi.fn(async (_command: unknown, { confirmed }: { confirmed: boolean }) => {
      if (!confirmed) throw refusal;
    });
    await renderInLedger(<OperationForm type="EXPENSE" accounts={ACCOUNTS} categories={CATEGORIES} original={ORIGINAL} submitLabel="Guardar" onSubmit={onSubmit} />);
    await quickUser().click(screen.getByRole("button", { name: "Guardar" }));
    const question = await screen.findByRole("dialog", { name: "El saldo quedaría en negativo" });
    expect(question).toHaveTextContent("Saldo resultante-50,00 ARS");
    await quickUser().click(within(question).getByRole("button", { name: "Registrar igual" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const [first, second] = onSubmit.mock.calls;
    expect(second![0]).toEqual(first![0]);
    expect(onSubmit.mock.calls.map(([, extra]) => extra)).toEqual([
      { categoryId: PHARMACY.id, confirmed: false },
      { categoryId: PHARMACY.id, confirmed: true },
    ]);
  });
});
