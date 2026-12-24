import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { PreferencesScreen } from ".";

describe("Ajustes", () => {
  it("leads to every screen that sets up the ledger", async () => {
    await renderInLedger(<PreferencesScreen />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Ajustes");
    expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Cuentas y categorías", `/l/${LEDGER_A}/accounts`],
      ["Categorías", `/l/${LEDGER_A}/categories`],
      ["Tipos de cambio", `/l/${LEDGER_A}/rates`],
      ["Saldos declarados", `/l/${LEDGER_A}/assertions`],
      ["Importar y exportar", `/l/${LEDGER_A}/import-export`],
      ["Configuración", `/l/${LEDGER_A}/settings`],
      ["Auditoría", `/l/${LEDGER_A}/audit`],
    ]);
  });
});
