import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CategoryForm } from "@/components/CategoryForm";
import { uuid } from "@/lib/testing/accounts";
import { LEDGER_A, type overview } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { apiError, type ApiHandlers } from "@/lib/testing/renderWithApi";
import { CATEGORIES } from "@/lib/testing/wallet";
import { trpc } from "@/lib/trpc/client";

const NEW_ID = uuid(113);

async function setup(create: ApiHandlers[string] = () => ({ id: NEW_ID }), ledger: Parameters<typeof overview>[0] = {}) {
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  const view = await renderInLedger(<CategoryForm type="EXPENSE" onSaved={onSaved} onCancel={onCancel} />, { "category.create": create }, ledger);
  return { onSaved, onCancel, creations: () => view.inputsOf("category.create") };
}
const typeName = (name: string) => userEvent.type(screen.getByLabelText("Nombre"), name);
const save = () => userEvent.click(screen.getByRole("button", { name: "Guardar" }));

describe("CategoryForm", () => {
  it("creates a category with the name, icon and colour chosen", async () => {
    const { creations, onSaved } = await setup();
    await typeName("Mascotas");
    await userEvent.click(screen.getByRole("radio", { name: "Salud" }));
    await userEvent.click(screen.getByRole("radio", { name: "Rosa" }));
    await save();
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(NEW_ID));
    expect(creations()).toEqual([{ ledgerId: LEDGER_A, type: "EXPENSE", name: "Mascotas", icon: "health", colour: "rose" }]);
  });

  it("starts with the generic icon in grey", async () => {
    await setup();
    expect(screen.getByRole("radio", { name: "Otros" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Gris" })).toBeChecked();
  });

  it("asks for a name and sends nothing", async () => {
    const { creations, onSaved } = await setup();
    await save();
    expect(await screen.findByText("Ingrese un nombre.")).toBeInTheDocument();
    expect(creations()).toEqual([]);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("shows the server's refusal of a repeated name", async () => {
    const { onSaved } = await setup(() => {
      throw apiError("name: ya existe una categoría con ese nombre", { code: "BAD_REQUEST", appCode: "VALIDATION" });
    });
    await typeName("Comida");
    await save();
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya existe una categoría con ese nombre");
    expect(screen.getByLabelText("Nombre")).toHaveValue("Comida");
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("reads the categories again before handing over the new one", async () => {
    let answer: (categories: typeof CATEGORIES) => void = () => {};
    const list = vi
      .fn()
      .mockReturnValueOnce(CATEGORIES)
      .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const onSaved = vi.fn();
    function Listing() {
      trpc.category.list.useQuery({ ledgerId: LEDGER_A });
      return <CategoryForm type="EXPENSE" onSaved={onSaved} onCancel={() => {}} />;
    }
    await renderInLedger(<Listing />, { "category.create": () => ({ id: NEW_ID }), "category.list": list });
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    await typeName("Mascotas");
    await save();
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(onSaved).not.toHaveBeenCalled();
    answer(CATEGORIES);
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(NEW_ID));
  });

  it("changes the category it is given instead of creating one", async () => {
    const category = { id: NEW_ID, name: "Farmacia", icon: "health", colour: "sky" } as const;
    const onSaved = vi.fn();
    const view = await renderInLedger(<CategoryForm type="EXPENSE" category={category} onSaved={onSaved} onCancel={() => {}} />, { "category.update": () => undefined });
    expect(screen.getByRole("form", { name: "Editar categoría" })).toBeInTheDocument();
    expect(screen.getByLabelText("Nombre")).toHaveValue("Farmacia");
    expect(screen.getByRole("radio", { name: "Salud" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Celeste" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "Rosa" }));
    await save();
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(NEW_ID));
    expect(view.inputsOf("category.update")).toEqual([{ ledgerId: LEDGER_A, categoryId: NEW_ID, name: "Farmacia", icon: "health", colour: "rose" }]);
    expect(view.inputsOf("category.create")).toEqual([]);
  });

  it("is left without saving", async () => {
    const { creations, onCancel } = await setup();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(creations()).toEqual([]);
  });

  it("saves nothing in an archived ledger", async () => {
    const { creations } = await setup(undefined, { ledger: { status: "ARCHIVED" } });
    await typeName("Mascotas{Enter}");
    await save();
    expect(creations()).toEqual([]);
  });
});
