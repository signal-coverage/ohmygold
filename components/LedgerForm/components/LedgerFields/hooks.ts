import { useRouter } from "next/navigation";
import { useForm } from "@/lib/forms/useForm";
import { ledgerPath } from "@/lib/ledger/routes";
import { trpc } from "@/lib/trpc/client";
import type { LedgerValues, SystemCurrencies } from "./types";
import { ledgerSchema } from "./utils";

export function useLedgerForm(currencies: SystemCurrencies) {
  const router = useRouter();
  const utils = trpc.useUtils();
  // Settled, not only succeeded: when the reply is lost the ledger may exist all the same.
  const create = trpc.ledger.create.useMutation({ onSettled: () => void utils.ledger.list.invalidate() });
  const initial: LedgerValues = { name: "", functionalCurrency: null };
  const form = useForm({
    schema: ledgerSchema(currencies),
    initial,
    resetOnSuccess: true,
    // The id is the idempotency key of the creation, so a retry finds the ledger instead of making another.
    onSubmit: async (ledger, { idempotencyKey }) => {
      const { ledgerId } = await create.mutateAsync({ ...ledger, ledgerId: idempotencyKey });
      router.push(ledgerPath(ledgerId));
    },
  });
  return { form };
}
