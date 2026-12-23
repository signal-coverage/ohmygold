import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { renderWithApi } from "@/lib/testing/renderWithApi";
import TemplatesPage from "./page";

// The session check is a server-only call; pages-protection.test.ts guards that every page makes it.
vi.mock("@clerk/nextjs/server", () => ({ auth: { protect: vi.fn() } }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("downloads the empty workbook and says what it is, with no ledger needed", async () => {
  const fetched = vi.fn(async () => new Response("x"));
  vi.stubGlobal("fetch", fetched);
  URL.createObjectURL = () => "blob:x";
  URL.revokeObjectURL = () => {};
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  renderWithApi(await TemplatesPage(), {});
  expect(screen.getByRole("heading", { level: 1, name: "Plantillas" })).toBeInTheDocument();
  expect(screen.getByText("Un archivo de Excel es una copia, no un respaldo")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Descargar la plantilla" }));
  await waitFor(() => expect(click).toHaveBeenCalledOnce());
  expect(fetched.mock.calls).toEqual([["/api/workbook/template", { headers: { "x-wall-clock": expect.any(String) } }]]);
});
