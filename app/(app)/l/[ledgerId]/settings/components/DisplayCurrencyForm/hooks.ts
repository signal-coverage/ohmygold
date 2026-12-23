import { useToast } from "@/components/ui/Toast";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshLedger } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import type { DisplayCurrencyValues } from "./types";
import { displayCurrencySchema } from "./utils";

export function useDisplayCurrencyForm() {
  const { ledgerId, currencies, displayCurrency } = useCurrentLedger();
  const toast = useToast();
  const save = trpc.settings.setDisplayCurrency.useMutation({ onSettled: useRefreshLedger() });
  const form = useForm<DisplayCurrencyValues, { currency: string }>({
    schema: displayCurrencySchema(currencies),
    initial: { currency: displayCurrency },
    onSubmit: async ({ currency }) => {
      await save.mutateAsync({ ledgerId, currency });
      toast.success("Moneda de visualización guardada.");
    },
  });
  return { form, options: currencies.map(({ code }) => ({ value: code, label: code })) };
}
