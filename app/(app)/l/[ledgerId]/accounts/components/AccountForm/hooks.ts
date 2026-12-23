import { useToast } from "@/components/ui/Toast";
import type { Account } from "@/lib/accounts/types";
import { nowIn } from "@/lib/format";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { NO_PARENT, SUBTYPE_OPTIONS } from "./consts";
import type { AccountValues, CreatableKind } from "./types";
import { accountSchema } from "./utils";

export function useAccountForm(accounts: readonly Account[], onDone: () => void) {
  const { ledgerId, ledger, currencies, readOnlyReason } = useCurrentLedger();
  const utils = trpc.useUtils();
  const toast = useToast();
  // Settled, not only succeeded: when the reply is lost the account may exist all the same.
  const create = trpc.account.create.useMutation({ onSettled: () => void utils.account.list.invalidate({ ledgerId }) });
  const currencyOptions = currencies.map(({ code }) => ({ value: code, label: code }));
  const initial: AccountValues = {
    kind: "ASSET",
    name: "",
    subtype: SUBTYPE_OPTIONS[0]!.value,
    currency: null,
    parentId: NO_PARENT.value,
    openedAt: nowIn(ledger.timezone).date,
  };
  const form = useForm({
    schema: accountSchema(accounts, currencyOptions),
    initial,
    onSubmit: async (account, { idempotencyKey }) => {
      await create.mutateAsync({ ...account, ledgerId, accountId: idempotencyKey });
      toast.success(`${account.name} was created.`);
      onDone();
    },
  });

  function changeKind(kind: string) {
    form.setField("kind", kind as CreatableKind);
    // A parent must be of the same kind.
    form.setField("parentId", NO_PARENT.value);
  }

  return { form, currencies: currencyOptions, changeKind, readOnlyReason };
}
