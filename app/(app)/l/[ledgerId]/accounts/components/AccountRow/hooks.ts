import { useToast } from "@/components/ui/Toast";
import type { Account } from "@/lib/accounts/types";
import { submitErrorMessage } from "@/lib/forms/errors";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";

/** Closes an open account and reopens a closed one. The server repeats neither, so a double press is harmless. */
export function useAccountStatus(account: Account) {
  const { ledgerId, readOnlyReason } = useCurrentLedger();
  const utils = trpc.useUtils();
  const toast = useToast();
  const options = (done: string) => ({
    onSuccess: () => toast.success(`${account.name} ${done}.`),
    onError: (error: unknown) => toast.error(`${account.name}: ${submitErrorMessage(error)}`),
    onSettled: () => void utils.account.list.invalidate({ ledgerId }),
  });
  const close = trpc.account.close.useMutation(options("está cerrada"));
  const reopen = trpc.account.reopen.useMutation(options("vuelve a estar abierta"));
  const { mutate, isPending } = account.status === "OPEN" ? close : reopen;
  return { toggle: () => mutate({ ledgerId, accountId: account.id }), isPending, readOnlyReason };
}
