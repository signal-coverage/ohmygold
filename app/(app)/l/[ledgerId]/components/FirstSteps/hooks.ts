import { holdingAccounts } from "@/lib/accounts/options";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ledgerPath } from "@/lib/ledger/routes";
import { trpc } from "@/lib/trpc/client";
import type { Step } from "./types";

export function useFirstSteps(): { steps: Step[]; canWrite: boolean } {
  const { ledgerId, ledger, canWrite } = useCurrentLedger();
  // While they load, or if they fail, nothing is marked as done and every link still works.
  const accounts = trpc.account.list.useQuery({ ledgerId }, { enabled: canWrite });
  const rates = trpc.rate.list.useQuery({ ledgerId }, { enabled: canWrite });
  return {
    canWrite,
    steps: [
      {
        label: "Cree sus cuentas",
        hint: "Dónde está su dinero: una cuenta bancaria, efectivo, una billetera.",
        href: ledgerPath(ledgerId, "/accounts"),
        isDone: holdingAccounts(accounts.data ?? [], ["ASSET", "LIABILITY"]).length > 0,
      },
      {
        label: "Agregue un tipo de cambio",
        hint: `Solo es necesario si tiene una moneda distinta de ${ledger.functionalCurrency}.`,
        href: ledgerPath(ledgerId, "/rates"),
        isDone: (rates.data ?? []).length > 0,
      },
      {
        label: "Registre un saldo inicial",
        hint: 'Lo que tiene hoy cada cuenta. Elija el tipo "Saldo inicial".',
        href: ledgerPath(ledgerId, "/operations/new"),
        isDone: false,
      },
    ],
  };
}
