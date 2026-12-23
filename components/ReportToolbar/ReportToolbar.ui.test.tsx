import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nav } from "@/lib/testing/navigation";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { choose, optionsOf } from "@/lib/testing/user";
import { ReportToolbar, useReportOptions } from ".";
import type { ReportConfig } from "./types";

vi.mock("next/navigation", async () => (await import("@/lib/testing/navigation")).navigationMock("/l/x/reports/r"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") });
  nav.reset();
});
afterEach(() => void vi.useRealTimers());

function Report(config: ReportConfig) {
  const report = useReportOptions(config);
  return (
    <>
      <ReportToolbar {...report} />
      <output>{JSON.stringify(report.options)}</output>
    </>
  );
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const update = () => userEvent.click(screen.getByRole("button", { name: "Actualizar informe" }));

describe("ReportToolbar", () => {
  it("writes the dates, the currency and the recording day to the URL, all of them, when asked to", async () => {
    await renderInLedger(<Report period="range" hasCurrency />);
    type("Desde", "2026-11-01");
    type("Según lo registrado al", "2026-12-10");
    expect(await optionsOf("Moneda")).toEqual(["ARS", "USD"]);
    await choose("Moneda", "USD");
    expect(nav.push).not.toHaveBeenCalled();
    await update();
    expect(nav.push).toHaveBeenCalledExactlyOnceWith("/l/x/reports/r?from=2026-11-01&to=2026-12-23&currency=USD&recorded=2026-12-10");
    expect(screen.getByRole("status")).toHaveTextContent('"currency":"USD"');
  });

  it("shows what the link says, also after going back", async () => {
    nav.reset("from=2026-03-01&to=2026-03-31&currency=USD");
    await renderInLedger(<Report period="range" hasCurrency />);
    expect(screen.getByLabelText("Desde")).toHaveValue("2026-03-01");
    act(() => nav.go("/r?from=2026-04-01&to=2026-04-30&currency=ARS"));
    await waitFor(() => expect(screen.getByLabelText("Desde")).toHaveValue("2026-04-01"));
    expect(screen.getByLabelText("Hasta")).toHaveValue("2026-04-30");
  });

  it.each([
    ["Desde", "", "Ingrese una fecha que exista."],
    ["Desde", "2026-12-24", "Elija un día que ya haya empezado."],
    ["Hasta", "2025-12-31", "Es anterior al inicio."],
    ["Según lo registrado al", "2026-12-24", "Elija un día hasta hoy."],
    ["Según lo registrado al", "2025-12-31", "Elija un día igual o posterior al inicio del período."],
  ])("refuses %s %j", async (label, value, message) => {
    await renderInLedger(<Report period="range" hasCurrency />);
    type(label, value);
    await update();
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("offers only what the report understands", async () => {
    await renderInLedger(<Report period="day" />);
    expect(screen.getByLabelText("A la fecha")).toHaveValue("");
    for (const label of ["Desde", "Hasta"]) expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Moneda/ })).not.toBeInTheDocument();
    type("A la fecha", "2026-12-24");
    await update();
    expect(await screen.findByText("Elija un día hasta hoy.")).toBeInTheDocument();
  });

  it("works for a viewer: reading is not a write", async () => {
    await renderInLedger(<Report period="range" />, {}, { role: "VIEWER" });
    await update();
    expect(nav.push).toHaveBeenCalledOnce();
  });
});
