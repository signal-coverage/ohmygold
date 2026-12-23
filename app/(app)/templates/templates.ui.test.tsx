import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { renderWithApi } from "@/lib/testing/renderWithApi";
import TemplatesPage from "./page";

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
  renderWithApi(<TemplatesPage />, {});
  expect(screen.getByRole("heading", { level: 1, name: "Templates" })).toBeInTheDocument();
  expect(screen.getByText("A workbook is a copy, not a backup")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Download the template" }));
  await waitFor(() => expect(click).toHaveBeenCalledOnce());
  expect(fetched.mock.calls).toEqual([["/api/workbook/template"]]);
});
