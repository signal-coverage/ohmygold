import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { ReportsScreen } from ".";

describe("Reportes", () => {
  it("leads to every report by its name", async () => {
    await renderInLedger(<ReportsScreen />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Reportes");
    expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Patrimonio neto", `/l/${LEDGER_A}/reports/net-worth`],
      ["Ingresos y gastos", `/l/${LEDGER_A}/reports/income-expense`],
      ["Flujo de fondos", `/l/${LEDGER_A}/reports/cash-flow`],
      ["Extracto", `/l/${LEDGER_A}/reports/statement`],
      ["Variación del patrimonio", `/l/${LEDGER_A}/reports/bridge`],
    ]);
  });
});
