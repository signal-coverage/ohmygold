import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LEDGER_A, type overview } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { apiError, type ApiHandlers } from "@/lib/testing/renderWithApi";
import { quickUser } from "@/lib/testing/user";
import { CATEGORIES, COMIDA_ID, SUELDO_ID } from "@/lib/testing/wallet";
import { CategoriesScreen } from ".";

const NEW_ID = "33333333-3333-4333-8333-333333333333";

async function setup(handlers: ApiHandlers = {}, ledger: Parameters<typeof overview>[0] = {}) {
  const view = await renderInLedger(<CategoriesScreen />, { "category.list": () => CATEGORIES, ...handlers }, ledger);
  await screen.findByRole("tablist", { name: "Tipo de movimiento" });
  return view;
}

const click = (role: "button" | "tab", name: string) => quickUser().click(screen.getByRole(role, { name }));
/** What the open tab lists, one line per category. */
const listed = () => within(screen.getByRole("tabpanel")).queryAllByRole("listitem");
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

describe("Categorías", () => {
  it("shows one tab per type with that type's categories", async () => {
    await setup();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Categorías");
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Gastos", "Ingresos", "Transferencias", "Conversiones"]);
    expect(listed()).toHaveLength(1);
    expect(listed()[0]).toHaveTextContent("Comida");
    expect(listed()[0]).toHaveTextContent("3 movimientos");

    await click("tab", "Ingresos");
    expect(listed()).toHaveLength(1);
    expect(listed()[0]).toHaveTextContent("Sueldo");
    expect(listed()[0]).toHaveTextContent("0 movimientos");
    expect(screen.queryByText("Comida")).not.toBeInTheDocument();

    await click("tab", "Transferencias");
    expect(listed()[0]).toHaveTextContent("Ahorro");
    await click("tab", "Conversiones");
    expect(listed()[0]).toHaveTextContent("Cambio");
  });

  it("counts a single movement in the singular", async () => {
    await setup({ "category.list": () => [{ ...CATEGORIES[0]!, movements: 1 }] });
    expect(listed()[0]).toHaveTextContent("1 movimiento");
    expect(listed()[0]).not.toHaveTextContent("1 movimientos");
    await click("button", "Eliminar Comida");
    expect(await screen.findByRole("dialog")).toHaveTextContent("está en 1 movimiento. Cámbiele la categoría antes de eliminarla.");
  });

  it("links a category in use to its movements", async () => {
    await setup();
    const link = within(listed()[0]!).getByRole("link", { name: "Ver movimientos de Comida" });
    expect(link).toHaveTextContent("Ver movimientos");
    expect(link).toHaveAttribute("href", `/l/${LEDGER_A}/journal?category=${COMIDA_ID}`);

    await click("tab", "Ingresos");
    expect(within(listed()[0]!).queryByRole("link")).not.toBeInTheDocument();
  });

  it("keeps a width for the name, so the actions go below it rather than squeeze it", async () => {
    await setup();
    // jsdom lays nothing out: without a minimum the name shrinks to a letter per line next to the actions.
    expect(screen.getByText("Comida").parentElement).toHaveClass("min-w-32", "flex-1");
  });

  it("links to the movements from where it says they keep the category", async () => {
    await setup();
    await click("button", "Eliminar Comida");
    const dialog = await screen.findByRole("dialog", { name: "Eliminar Comida" });
    expect(within(dialog).getByRole("link", { name: "Ver movimientos de Comida" })).toHaveAttribute("href", `/l/${LEDGER_A}/journal?category=${COMIDA_ID}`);
  });

  it("says when a type has no categories yet", async () => {
    await setup({ "category.list": () => [] });
    expect(within(screen.getByRole("tabpanel")).getByText("Todavía no hay categorías de este tipo.")).toBeInTheDocument();
    expect(listed()).toEqual([]);
  });

  it("opens the form for the tab's type", async () => {
    const view = await setup({ "category.create": () => ({ id: NEW_ID }) });
    await click("tab", "Ingresos");
    await click("button", "Nueva categoría");
    const dialog = await screen.findByRole("dialog", { name: "Nueva categoría" });
    await quickUser().type(within(dialog).getByLabelText("Nombre"), "Alquiler");
    await quickUser().click(within(dialog).getByRole("button", { name: "Guardar" }));
    await closed();
    expect(view.inputsOf("category.create")).toEqual([{ ledgerId: LEDGER_A, type: "INCOME", name: "Alquiler", icon: "other", colour: "neutral" }]);
  });

  it("renames keeping its icon and colour", async () => {
    const list = vi
      .fn()
      .mockReturnValueOnce(CATEGORIES)
      .mockReturnValue([{ ...CATEGORIES[0]!, name: "Alimentos" }]);
    const view = await setup({ "category.list": list, "category.update": () => undefined });
    await click("button", "Editar Comida");
    const dialog = await screen.findByRole("dialog", { name: "Editar categoría" });
    const name = within(dialog).getByLabelText("Nombre");
    expect(name).toHaveValue("Comida");
    await quickUser().clear(name);
    await quickUser().type(name, "Alimentos");
    await quickUser().click(within(dialog).getByRole("button", { name: "Guardar" }));
    await closed();
    expect(view.inputsOf("category.update")).toEqual([{ ledgerId: LEDGER_A, categoryId: COMIDA_ID, name: "Alimentos", icon: "food", colour: "orange" }]);
    expect(view.inputsOf("category.create")).toEqual([]);
    await waitFor(() => expect(listed()[0]).toHaveTextContent("Alimentos"));
  });

  it("does not delete a category with movements, and says how many", async () => {
    const view = await setup();
    await click("button", "Eliminar Comida");
    const dialog = await screen.findByRole("dialog", { name: "Eliminar Comida" });
    expect(dialog).toHaveTextContent("La categoría «Comida» está en 3 movimientos. Cámbieles la categoría antes de eliminarla.");
    expect(within(dialog).queryByRole("button", { name: "Eliminar" })).not.toBeInTheDocument();
    await quickUser().click(within(dialog).getByRole("button", { name: "Entendido" }));
    await closed();
    expect(view.inputsOf("category.remove")).toEqual([]);
  });

  it("deletes an unused one after confirming", async () => {
    const list = vi.fn().mockReturnValueOnce(CATEGORIES).mockReturnValue([CATEGORIES[0]!]);
    const view = await setup({ "category.list": list, "category.remove": () => undefined });
    await click("tab", "Ingresos");
    await click("button", "Eliminar Sueldo");
    const dialog = await screen.findByRole("dialog", { name: "Eliminar Sueldo" });
    expect(view.inputsOf("category.remove")).toEqual([]);
    await quickUser().click(within(dialog).getByRole("button", { name: "Eliminar" }));
    await closed();
    expect(view.inputsOf("category.remove")).toEqual([{ ledgerId: LEDGER_A, categoryId: SUELDO_ID }]);
    expect(await screen.findByText("Se eliminó Sueldo.")).toBeInTheDocument();
    await waitFor(() => expect(listed()).toEqual([]));
  });

  it("keeps the dialog open and says why when the server refuses", async () => {
    const refusal = "La categoría «Sueldo» está en 1 movimiento. Cámbiele la categoría antes de eliminarla.";
    const view = await setup({
      "category.remove": () => {
        throw apiError(refusal, { code: "CONFLICT", appCode: "CATEGORY_IN_USE" });
      },
    });
    await click("tab", "Ingresos");
    await click("button", "Eliminar Sueldo");
    const dialog = await screen.findByRole("dialog", { name: "Eliminar Sueldo" });
    await quickUser().click(within(dialog).getByRole("button", { name: "Eliminar" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(refusal);
    // Someone else used it in the meantime: the counts on screen are out of date.
    await waitFor(() => expect(view.inputsOf("category.list")).toHaveLength(2));
  });

  it("shows a category as in use once the refusal turns out to be that it has movements", async () => {
    const refusal = "La categoría «Sueldo» está en 1 movimiento. Cámbiele la categoría antes de eliminarla.";
    const used = CATEGORIES.map((category) => (category.id === SUELDO_ID ? { ...category, movements: 1 } : category));
    await setup({
      "category.list": vi.fn().mockReturnValueOnce(CATEGORIES).mockReturnValue(used),
      "category.remove": () => {
        throw apiError(refusal, { code: "CONFLICT", appCode: "CATEGORY_IN_USE" });
      },
    });
    await click("tab", "Ingresos");
    await click("button", "Eliminar Sueldo");
    const dialog = await screen.findByRole("dialog", { name: "Eliminar Sueldo" });
    await quickUser().click(within(dialog).getByRole("button", { name: "Eliminar" }));

    expect(await within(dialog).findByRole("link", { name: "Ver movimientos de Sueldo" })).toBeInTheDocument();
    expect(dialog).toHaveTextContent(refusal);
    expect(dialog).not.toHaveTextContent("No tiene movimientos");
    expect(within(dialog).queryByRole("button", { name: "Eliminar" })).not.toBeInTheDocument();
  });

  it.each([
    ["a viewer", { role: "VIEWER" as const }],
    ["an archived ledger", { ledger: { status: "ARCHIVED" as const } }],
  ])("changes nothing for %s", async (_who, ledger) => {
    await setup({}, ledger);
    for (const name of ["Nueva categoría", "Editar Comida", "Eliminar Comida"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-disabled", "true");
      await click("button", name);
    }
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
