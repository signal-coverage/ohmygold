"use client";

import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { formatLocalDate } from "@/lib/format";
import { LockForm } from "./components/LockForm";
import { ReopenForm } from "./components/ReopenForm";
import { usePeriodLock } from "./hooks";
import { NOTE } from "./styles";

/** Where the lock is, moving it forward, and reopening. */
export function PeriodLock() {
  const { lockedThrough, lastEndedDay, canAdvance, reopenReason, isOwnerMissing, reopening } = usePeriodLock();
  return (
    <>
      <p>{lockedThrough === undefined ? "No period is locked." : `The books are locked through ${formatLocalDate(lockedThrough)}.`}</p>
      {canAdvance ? <LockForm lockedThrough={lockedThrough} lastEndedDay={lastEndedDay} /> : <p className={NOTE}>Every day that has ended is locked.</p>}
      {lockedThrough !== undefined && (
        <>
          <Button variant="secondary" disabledReason={reopenReason} onPress={() => reopening.open(lockedThrough)}>
            Reopen a period
          </Button>
          {isOwnerMissing && <p className={NOTE}>{reopenReason}</p>}
        </>
      )}
      <Modal title="Reopen a period" isOpen={reopening.subject !== undefined} onClose={reopening.close}>
        {reopening.subject !== undefined && <ReopenForm lockedThrough={reopening.subject} onDone={reopening.close} />}
      </Modal>
    </>
  );
}
