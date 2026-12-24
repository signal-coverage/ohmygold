import { useMemo, useState } from "react";
import type { OperationCommand, OperationExtra } from "@/components/OperationForm";
import { useToast } from "@/components/ui/Toast";
import { addDays, formatLocalDate } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshBooks } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import { useAssignCategory } from "../../../CategoryDialog/hooks";
import { titleOf } from "../../../JournalScreen/utils";
import { originalValues } from "../../utils";
import type { CorrectFormProps } from "./types";

export function useCorrection({ item, accounts, onDone }: Pick<CorrectFormProps, "item" | "accounts" | "onDone">) {
  const { ledgerId, ledger } = useCurrentLedger();
  const toast = useToast();
  const original = useMemo(
    () => originalValues(item, accounts, { functional: ledger.functionalCurrency }),
    [item, accounts, ledger.functionalCurrency],
  );
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string>();
  const [redateIfLocked, setRedate] = useState(false);
  const correct = trpc.operation.correct.useMutation({ onSettled: useRefreshBooks() });
  const assignCategory = useAssignCategory(item, onDone);

  return {
    original,
    reason,
    reasonError,
    changeReason(text: string) {
      setReason(text);
      setReasonError(undefined);
    },
    hasReason() {
      setReasonError(reason.trim() === "" ? "Indique qué estaba mal." : undefined);
      return reason.trim() !== "";
    },
    redateIfLocked,
    setRedate,
    firstOpenDay: ledger.lockedThrough === undefined ? undefined : formatLocalDate(addDays(ledger.lockedThrough, 1)),
    /** For a change of category alone. Asking to move the operation to another day asks for a correction. */
    relabel: redateIfLocked ? undefined : assignCategory,
    async save(replacement: OperationCommand, { categoryId }: OperationExtra) {
      await correct.mutateAsync({ ledgerId, operationId: item.operationId, reason: reason.trim(), replacement, redateIfLocked, ...(categoryId !== undefined && { categoryId }) });
      toast.success(`Se corrigió ${titleOf(item)}.`);
      onDone();
    },
  };
}
