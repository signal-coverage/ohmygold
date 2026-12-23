import { useMemo, useState } from "react";
import type { OperationCommand } from "@/components/OperationForm";
import { useToast } from "@/components/ui/Toast";
import { addDays, formatLocalDate } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshBooks } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import { originalValues } from "../../utils";
import type { CorrectFormProps } from "./types";

export function useCorrection({ item, accounts, onDone }: CorrectFormProps) {
  const { ledgerId, ledger } = useCurrentLedger();
  const toast = useToast();
  const original = useMemo(
    () => originalValues(item, accounts, { functional: ledger.functionalCurrency, timezone: ledger.timezone }),
    [item, accounts, ledger.functionalCurrency, ledger.timezone],
  );
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string>();
  const [redateIfLocked, setRedate] = useState(false);
  const correct = trpc.operation.correct.useMutation({ onSettled: useRefreshBooks() });

  return {
    original,
    reason,
    reasonError,
    changeReason(text: string) {
      setReason(text);
      setReasonError(undefined);
    },
    hasReason() {
      setReasonError(reason.trim() === "" ? "Say what was wrong." : undefined);
      return reason.trim() !== "";
    },
    redateIfLocked,
    setRedate,
    firstOpenDay: ledger.lockedThrough === undefined ? undefined : formatLocalDate(addDays(ledger.lockedThrough, 1)),
    async save(replacement: OperationCommand) {
      await correct.mutateAsync({ ledgerId, operationId: item.operationId, reason: reason.trim(), replacement, redateIfLocked });
      toast.success(`${item.description} was corrected.`);
      onDone();
    },
  };
}
