import { useToast } from "@/components/ui/Toast";
import { accountOptions, holdingAccounts } from "@/lib/accounts/options";
import { nowIn } from "@/lib/format";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import type { Assertion, AssertionFormProps, AssertionValues } from "./types";
import { assertionSchema, currencyOf } from "./utils";

export function useAssertionForm({ accounts }: AssertionFormProps) {
  const { ledgerId, ledger, currencies, readOnlyReason } = useCurrentLedger();
  const toast = useToast();
  const offered = holdingAccounts(accounts, ["ASSET", "LIABILITY"]);
  // It reads the whole ledger, so it runs when asked and after a declaration, not on every visit.
  const check = trpc.audit.integrityCheck.useQuery({ ledgerId }, { enabled: false });
  const assert = trpc.operation.assert.useMutation();
  const form = useForm<AssertionValues, Assertion>({
    schema: assertionSchema(offered, currencies, ledger.timezone),
    initial: { accountId: null, at: nowIn(ledger.timezone), balance: "", evidence: "" },
    onSubmit: async (assertion) => {
      await assert.mutateAsync({ ledgerId, ...assertion });
      toast.success("Balance declared.");
      startNext();
      void check.refetch();
    },
  });

  /** The account stays, to read what the check found in it. */
  function startNext() {
    form.setField("balance", "");
    form.setField("evidence", "");
    form.setField("at", nowIn(ledger.timezone));
  }

  return {
    form,
    check,
    account: offered.find((a) => a.id === form.values.accountId),
    currency: currencyOf(form.values.accountId, offered, currencies),
    options: accountOptions(offered, accounts),
    timezone: ledger.timezone,
    readOnlyReason,
  };
}
