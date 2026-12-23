import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNTS, BANK_ARS, CASH_ARS, uuid } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import type { RouterOutputs } from "@/lib/trpc/client";
import { AuditScreen } from ".";

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") }));
afterEach(() => void vi.useRealTimers());

type Report = RouterOutputs["audit"]["integrityCheck"];
const HASH = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
const CLEAN: Report = { findings: [], checkedEntries: 1234, auditHead: { seq: 1300, hash: HASH } };
const setup = (check: () => Report, ledger = {}) => renderInLedger(<AuditScreen />, { "account.list": () => ACCOUNTS, "audit.integrityCheck": check }, ledger);
const run = () => userEvent.click(screen.getByRole("button", { name: "Verificar la contabilidad ahora" }));

describe("the integrity check", () => {
  it("runs only when asked to", async () => {
    const { inputsOf } = await setup(() => CLEAN);
    expect(screen.getByText("La contabilidad todavía no se verificó.")).toBeInTheDocument();
    expect(inputsOf("audit.integrityCheck")).toEqual([]);
    await run();
    await waitFor(() => expect(inputsOf("audit.integrityCheck")).toEqual([{ ledgerId: LEDGER_A }]));
  });

  it.each([
    ["an owner", {}],
    ["a viewer", { role: "VIEWER" as const }],
    ["an archived ledger", { ledger: { status: "ARCHIVED" as const } }],
  ])("says clearly that nothing was found, and exactly which history was read, for %s", async (_who, ledger) => {
    await setup(() => CLEAN, ledger);
    await run();
    expect(await screen.findByText("Sin hallazgos")).toBeInTheDocument();
    expect(screen.getByText("1.234")).toBeInTheDocument();
    expect(screen.getByText(HASH)).toBeInTheDocument();
    expect(screen.getByText("Fila 1.300")).toBeInTheDocument();
    expect(screen.getByText(/Verificado el 23 dic 2026, 12:00/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("lists each finding with its code, account and entry", async () => {
    await setup(() => ({
      ...CLEAN,
      findings: [
        { code: "ASSERTION_MISMATCH", accountId: BANK_ARS.id, message: "Se declaró 1000 y la contabilidad da 988.5 al 2026-12-01T13:00:00.000Z" },
        { code: "RATE_MISMATCH", accountId: CASH_ARS.id, entryId: uuid(9), message: "Posting x: functional 1 differs from 2" },
        { code: "AUDIT_CHAIN_BROKEN", message: "The audit hash chain does not verify" },
      ],
    }));
    await run();
    expect(await screen.findByRole("alert")).toHaveTextContent("Se encontraron 3 problemas");
    const rows = within(screen.getByRole("table", { name: "Hallazgos" })).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("El saldo declarado no coincide");
    expect(rows[0]).toHaveTextContent("ASSERTION_MISMATCH");
    expect(rows[0]).toHaveTextContent("Bank (ARS)");
    expect(rows[0]).toHaveTextContent("Usted declaró 1.000,00 ARS el 1 dic 2026, 13:00, pero la contabilidad indica 988,50 ARS.");
    expect(rows[1]).toHaveTextContent(uuid(9));
    expect(rows[2]).toHaveTextContent("El registro de auditoría no se verifica");
    expect(screen.queryByText("Sin hallazgos")).not.toBeInTheDocument();
  });

  it("does not leave an old clean result standing when a new check fails", async () => {
    let runs = 0;
    await setup(() => {
      if (++runs > 1) throw new Error("Failed to fetch");
      return CLEAN;
    });
    await run();
    await screen.findByText("Sin hallazgos");
    await run();
    expect(await screen.findByText("No se pudo verificar la contabilidad")).toBeInTheDocument();
    expect(screen.queryByText("Sin hallazgos")).not.toBeInTheDocument();
  });

  it("says when the ledger has no audit trail yet", async () => {
    await setup(() => ({ findings: [], checkedEntries: 0 }));
    await run();
    expect(await screen.findByText("Vacío")).toBeInTheDocument();
  });
});
