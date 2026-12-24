import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import type { ApiHandlers } from "@/lib/testing/renderWithApi";
import { CATEGORIES, WALLET_ACCOUNTS, movement, overview } from "@/lib/testing/wallet";
import { HomeScreen } from "../HomeScreen";
import { rectOf, stubViewport } from "./testing";

const session = vi.hoisted(() => ({ userId: "user_1" as string | null | undefined }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => ({ userId: session.userId }) }));

const HANDLERS: ApiHandlers = {
  "wallet.overview": () => overview(),
  "wallet.movements": () => ({ items: [movement()], hasMore: false }),
  "account.list": () => WALLET_ACCOUNTS,
  "category.list": () => CATEGORIES,
};

const DEFAULT = [["Disponible", "Gasto por categoría", "Este mes"], ["Movimientos"], ["Nuevo movimiento"]];
const loaded = () => waitFor(() => expect(screen.queryByRole("status", { name: /^Cargando/ })).not.toBeInTheDocument());
const setup = async (ui = <HomeScreen />) => {
  const view = await renderInLedger(ui, HANDLERS);
  await loaded();
  return view;
};

/** The headings on screen, column by column and top to bottom. */
const arrangement = () => [...document.querySelectorAll("[data-column]")].map((column) => [...column.querySelectorAll("h2")].map((heading) => heading.textContent));
const handle = (section: string) => screen.getByRole("button", { name: `Mover sección ${section}` });
const reset = () => screen.getByRole("button", { name: "Restablecer" });
const stored = (userId: string) => window.localStorage.getItem(`ohmygold.home-layout.v1:${userId}`);
const store = (userId: string, layout: string[][]) => window.localStorage.setItem(`ohmygold.home-layout.v1:${userId}`, JSON.stringify(layout));

/** Picks the section up with its handle, moves it with the arrows and drops it, one key at a time. */
async function keyboard(section: string, ...keys: string[]) {
  handle(section).focus();
  await userEvent.keyboard("[Space]");
  for (const key of keys) await userEvent.keyboard(key);
  await userEvent.keyboard("[Space]");
}

/** Drags the section by its handle, which is held until the pointer reaches the point. */
async function drag(section: string, to: { x: number; y: number }) {
  const grip = handle(section);
  const from = rectOf(grip.closest("[data-section]")!);
  const at = (x: number, y: number) => ({ clientX: x, clientY: y });
  const user = userEvent.setup();
  await user.pointer({ keys: "[MouseLeft>]", target: grip, coords: at(from.left + 10, from.top + 10) });
  // Past the distance that tells a drag from a click, and then to where it goes.
  await user.pointer({ coords: at(from.left + 30, from.top + 30) });
  await user.pointer({ coords: at(to.x, to.y) });
  await user.pointer({ keys: "[/MouseLeft]" });
}

beforeEach(() => {
  session.userId = "user_1";
  window.localStorage.clear();
  stubViewport("wide");
});
afterEach(() => vi.restoreAllMocks());

describe("the sections of the home", () => {
  it("each have a handle to move them, and nothing to restore yet", async () => {
    await setup();
    expect(arrangement()).toEqual(DEFAULT);
    for (const name of DEFAULT.flat()) expect(handle(name!)).toBeInTheDocument();
    expect(reset()).toBeDisabled();
  });

  it("say in Spanish how to move them", async () => {
    await setup();
    expect(handle("Este mes")).toHaveAttribute("aria-roledescription", "sección movible");
    expect(handle("Este mes")).toHaveAccessibleDescription(/presione la barra espaciadora.*las flechas.*Escape/);
  });

  it("are shown as this user arranged them, and another user sees the default", async () => {
    store("user_1", [["quickEntry"], ["movements", "available"], ["spending", "flows"]]);
    const view = await setup();
    expect(arrangement()).toEqual([["Nuevo movimiento"], ["Movimientos", "Disponible"], ["Gasto por categoría", "Este mes"]]);
    expect(reset()).toBeEnabled();
    view.unmount();
    session.userId = "user_2";
    await setup();
    expect(arrangement()).toEqual(DEFAULT);
  });

  it("go back to the default with Restablecer, which lasts", async () => {
    store("user_1", [["quickEntry"], ["movements", "available"], ["spending", "flows"]]);
    const view = await setup();
    await userEvent.click(reset());
    expect(arrangement()).toEqual(DEFAULT);
    expect(reset()).toBeDisabled();
    view.unmount();
    await setup();
    expect(arrangement()).toEqual(DEFAULT);
  });

  it("can still be rearranged where the browser lets nothing be kept", async () => {
    const refuse = () => {
      throw new DOMException("denied", "SecurityError");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(refuse);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(refuse);
    session.userId = "user_private";
    await setup();
    expect(arrangement()).toEqual(DEFAULT);
    await keyboard("Este mes", "[ArrowRight]");
    await waitFor(() => expect(arrangement()[1]).toContain("Este mes"));
    await userEvent.click(reset());
    expect(arrangement()).toEqual(DEFAULT);
  });

  it("are not arranged, and nothing is written, until the user is known", async () => {
    session.userId = undefined;
    const write = vi.spyOn(Storage.prototype, "setItem");
    await setup();
    await keyboard("Este mes", "[ArrowRight]");
    expect(arrangement()).toEqual(DEFAULT);
    expect(write).not.toHaveBeenCalled();
  });
});

describe("moving a section with the keyboard", () => {
  it("takes it to another column, says so, and leaves the focus on its handle", async () => {
    await setup();
    await keyboard("Este mes", "[ArrowRight]");
    await waitFor(() => expect(arrangement()).toEqual([["Disponible", "Gasto por categoría"], ["Este mes", "Movimientos"], ["Nuevo movimiento"]]));
    expect(JSON.parse(stored("user_1")!)).toEqual([["available", "spending"], ["flows", "movements"], ["quickEntry"]]);
    expect(screen.getByText("Soltó la sección Este mes sobre la sección Movimientos.")).toBeInTheDocument();
    await waitFor(() => expect(handle("Este mes")).toHaveFocus());
  });

  it("moves it up and down its column", async () => {
    await setup();
    await keyboard("Este mes", "[ArrowUp]");
    await waitFor(() => expect(arrangement()[0]).toEqual(["Disponible", "Este mes", "Gasto por categoría"]));
    await keyboard("Disponible", "[ArrowDown]");
    await waitFor(() => expect(arrangement()[0]).toEqual(["Este mes", "Disponible", "Gasto por categoría"]));
  });

  it.each([
    ["a short one into the middle column", [["available", "spending", "flows"], [], ["movements", "quickEntry"]], "Este mes", "[ArrowRight]", 1],
    ["a tall one into the first column", [[], ["movements", "available", "spending", "flows"], ["quickEntry"]], "Movimientos", "[ArrowLeft]", 0],
    ["the tallest one into the last column", [["quickEntry", "available"], ["movements", "spending", "flows"], []], "Nuevo movimiento", "[ArrowRight]", 2],
  ])("takes %s when it is empty", async (_what, layout, section, key, column) => {
    store("user_1", layout);
    await setup();
    // As many presses as it takes to get there.
    const steps = section === "Nuevo movimiento" ? [key, key] : [key];
    await keyboard(section, ...steps);
    await waitFor(() => expect(arrangement()[column]).toEqual([section]));
  });

  it("goes to the next column, however long what is there", async () => {
    stubViewport("wide", { movements: 4000 });
    await setup();
    await keyboard("Este mes", "[ArrowRight]");
    await waitFor(() => expect(arrangement()[1]).toEqual(["Este mes", "Movimientos"]));
    await keyboard("Nuevo movimiento", "[ArrowLeft]");
    await waitFor(() => expect(arrangement()).toEqual([["Disponible", "Gasto por categoría"], ["Nuevo movimiento", "Este mes", "Movimientos"], []]));
  });

  it("stays in its column going down past the last section", async () => {
    await setup();
    await keyboard("Este mes", "[ArrowDown]");
    expect(arrangement()).toEqual(DEFAULT);
  });

  it("is given up with Escape", async () => {
    await setup();
    handle("Este mes").focus();
    await userEvent.keyboard("[Space]");
    // The first thing heard once it is picked up.
    expect(screen.getByText("La sección Este mes está tomada, en su lugar.")).toBeInTheDocument();
    await userEvent.keyboard("[ArrowRight]");
    await userEvent.keyboard("[Escape]");
    expect(arrangement()).toEqual(DEFAULT);
    expect(screen.getByText("Canceló el movimiento. La sección Este mes quedó donde estaba.")).toBeInTheDocument();
    expect(stored("user_1")).toBeNull();
  });

  it("works with the columns one below another", async () => {
    stubViewport("narrow");
    await setup();
    await keyboard("Nuevo movimiento", "[ArrowUp]");
    await waitFor(() => expect(arrangement()).toEqual([["Disponible", "Gasto por categoría", "Este mes"], ["Nuevo movimiento", "Movimientos"], []]));
  });
});

describe("moving a section with the mouse", () => {
  it("takes it before the section it is dropped on in another column", async () => {
    await setup();
    await drag("Este mes", { x: 600, y: 400 });
    await waitFor(() => expect(arrangement()).toEqual([["Disponible", "Gasto por categoría"], ["Este mes", "Movimientos"], ["Nuevo movimiento"]]));
    expect(JSON.parse(stored("user_1")!)).toEqual([["available", "spending"], ["flows", "movements"], ["quickEntry"]]);
  });

  it("takes it to the section it is held over, however long that one is", async () => {
    stubViewport("wide", { movements: 4000 });
    await setup();
    await drag("Este mes", { x: 600, y: 600 });
    await waitFor(() => expect(arrangement()[1]).toEqual(["Este mes", "Movimientos"]));
  });

  it("takes it after the last section of a column when dropped on its lower half", async () => {
    await setup();
    await drag("Este mes", { x: 600, y: 700 });
    await waitFor(() => expect(arrangement()[1]).toEqual(["Movimientos", "Este mes"]));
  });

  it("takes it to the end of a column when dropped below the last section", async () => {
    await setup();
    await drag("Disponible", { x: 600, y: 1100 });
    await waitFor(() => expect(arrangement()[1]).toEqual(["Movimientos", "Disponible"]));
  });

  it("takes it before the section below the gap it is dropped in", async () => {
    store("user_1", [["available"], ["movements", "spending"], ["flows", "quickEntry"]]);
    await setup();
    await drag("Disponible", { x: 600, y: 912 });
    await waitFor(() => expect(arrangement()[1]).toEqual(["Movimientos", "Disponible", "Gasto por categoría"]));
  });

  it("is not taken to a section that its column has scrolled out of sight, below it", async () => {
    stubViewport("wide", {}, 800);
    store("user_1", [["available"], ["movements", "spending"], ["flows", "quickEntry"]]);
    await setup();
    await drag("Disponible", { x: 600, y: 1000 });
    await waitFor(() => expect(arrangement()[1]).toEqual(["Movimientos", "Gasto por categoría", "Disponible"]));
  });

  it.each([
    ["a short one", "Este mes"],
    ["a tall one", "Movimientos"],
    ["the tallest one", "Nuevo movimiento"],
  ])("takes %s into an empty column", async (_what, section) => {
    store("user_1", [["available", "spending", "flows", "movements", "quickEntry"], [], []]);
    await setup();
    await drag(section, { x: 1180, y: 40 });
    await waitFor(() => expect(arrangement()[2]).toEqual([section]));
  });

  it.each([
    ["above the board", { x: 600, y: -200 }],
    ["between two columns", { x: 364, y: 100 }],
  ])("leaves it where it was when dropped %s", async (_where, point) => {
    await setup();
    await drag("Este mes", point);
    expect(arrangement()).toEqual(DEFAULT);
    expect(stored("user_1")).toBeNull();
  });

  it("is started by the handle only, so the section's own controls keep working", async () => {
    await setup();
    const user = userEvent.setup();
    await user.pointer([{ keys: "[MouseLeft>]", target: screen.getByRole("heading", { name: "Este mes" }), coords: { clientX: 10, clientY: 750 } }, { coords: { clientX: 600, clientY: 100 } }, { keys: "[/MouseLeft]" }]);
    expect(arrangement()).toEqual(DEFAULT);
  });
});

describe("a section that was moved", () => {
  const panel = () => within(screen.getByRole("region", { name: /^(Nuevo|Editar) movimiento$/ }));
  const amount = () => panel().getByRole("textbox", { name: /^Importe/ });

  it("keeps what was typed in the panel", async () => {
    await setup();
    await userEvent.type(amount(), "1234");
    await keyboard("Nuevo movimiento", "[ArrowLeft]");
    await waitFor(() => expect(arrangement()[1]).toContain("Nuevo movimiento"));
    expect(amount()).toHaveValue("1234");
  });

  it("is still brought into view and focused when an edit starts", async () => {
    await setup();
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    await keyboard("Nuevo movimiento", "[ArrowLeft]");
    await waitFor(() => expect(arrangement()[1]).toContain("Nuevo movimiento"));
    await waitFor(() => expect(handle("Nuevo movimiento")).toHaveFocus());
    scroll.mockClear();
    await userEvent.click(screen.getByRole("button", { name: "Editar Supermercado" }));
    expect(amount()).toHaveFocus();
    expect(scroll.mock.contexts).toContain(screen.getByRole("region", { name: "Editar movimiento" }));
  });

  it("keeps its place when the home is opened again", async () => {
    function Reopenable() {
      const [isOpen, setOpen] = useState(true);
      return (
        <>
          <button onClick={() => setOpen(!isOpen)}>Ir y volver</button>
          {isOpen && <HomeScreen />}
        </>
      );
    }
    await setup(<Reopenable />);
    await keyboard("Este mes", "[ArrowRight]");
    await waitFor(() => expect(arrangement()[1]).toContain("Este mes"));
    await userEvent.click(screen.getByRole("button", { name: "Ir y volver" }));
    await userEvent.click(screen.getByRole("button", { name: "Ir y volver" }));
    await loaded();
    expect(arrangement()[1]).toContain("Este mes");
  });
});

/**
 * Stacked, going before the next column's first section is staying where it was, so a move down has to be able to land
 * after what it reaches.
 */
describe("moving a section down with the columns one below another", () => {
  // Top to bottom: the first column ends at 998, the second spans 1022 to 1922 and the third 1946 to 2946.
  beforeEach(() => stubViewport("narrow"));

  it.each([
    ["Movimientos", "Nuevo movimiento", 2696, [["Disponible", "Gasto por categoría", "Este mes"], [], ["Nuevo movimiento", "Movimientos"]]],
    ["Este mes", "Movimientos", 1722, [["Disponible", "Gasto por categoría"], ["Movimientos", "Este mes"], ["Nuevo movimiento"]]],
  ])("takes %s below %s with the mouse", async (section, _target, y, expected) => {
    await setup();
    await drag(section, { x: 300, y });
    await waitFor(() => expect(arrangement()).toEqual(expected));
  });

  it.each([
    ["Movimientos", "Nuevo movimiento", 3, [["Disponible", "Gasto por categoría", "Este mes"], [], ["Nuevo movimiento", "Movimientos"]]],
    ["Este mes", "Movimientos", 2, [["Disponible", "Gasto por categoría"], ["Movimientos", "Este mes"], ["Nuevo movimiento"]]],
  ])("takes %s below %s with one press of the arrow, and says where", async (section, _target, column, expected) => {
    await setup();
    await keyboard(section, "[ArrowDown]");
    await waitFor(() => expect(arrangement()).toEqual(expected));
    expect(screen.getByText(`Soltó la sección ${section} sobre la columna ${column}.`)).toBeInTheDocument();
  });

  it("goes one place further down with each press", async () => {
    store("user_1", [["available", "spending", "flows"], ["movements", "quickEntry"], []]);
    await setup();
    await keyboard("Este mes", "[ArrowDown]", "[ArrowDown]");
    await waitFor(() => expect(arrangement()).toEqual([["Disponible", "Gasto por categoría"], ["Movimientos", "Nuevo movimiento", "Este mes"], []]));
  });
});
