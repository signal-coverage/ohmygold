import { scaleOf } from "@/components/LedgerAmount";
import { useToast } from "@/components/ui/Toast";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshBooks } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import type { OpeningBalanceFormProps, OpeningFigures, OpeningValues } from "./types";
import { openingSchema } from "./utils";

export function useOpeningBalanceForm({ account, onDone }: OpeningBalanceFormProps) {
  const { ledgerId, ledger, currencies, readOnlyReason } = useCurrentLedger();
  // Settled, not only succeeded: when the reply is lost the balance may be there all the same.
  const record = trpc.wallet.record.useMutation({ onSettled: useRefreshBooks() });
  const toast = useToast();
  const currency = { code: account.currency, scale: scaleOf(currencies, account.currency) };
  const isForeign = account.currency !== ledger.functionalCurrency;
  const form = useForm<OpeningValues, OpeningFigures>({
    schema: openingSchema(currency, isForeign),
    initial: { amount: "", rate: "" },
    onSubmit: async (figures, { idempotencyKey }) => {
      await record.mutateAsync({ ledgerId, movement: { kind: "OPENING", accountId: account.accountId, ...figures, idempotencyKey } });
      toast.success("Saldo inicial guardado");
      onDone();
    },
  });
  return { form, currency, isForeign, functional: ledger.functionalCurrency, readOnlyReason };
}
