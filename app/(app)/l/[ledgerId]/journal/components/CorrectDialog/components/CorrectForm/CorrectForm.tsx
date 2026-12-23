"use client";

import { OperationForm } from "@/components/OperationForm";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { TextField } from "@/components/ui/TextField";
import { useCorrection } from "./hooks";
import type { CorrectFormProps } from "./types";

/** R2: a correction reverses the original and records its replacement in one step. */
export function CorrectForm({ item, accounts, onDone }: CorrectFormProps) {
  const { original, reason, reasonError, changeReason, hasReason, redateIfLocked, setRedate, firstOpenDay, save } = useCorrection({ item, accounts, onDone });
  if (original === undefined) {
    return (
      <Alert tone="info" title="This operation cannot be corrected here">
        It is split over several categories, which this form cannot hold. Reverse it and record it again.
      </Alert>
    );
  }
  const isReasonLost = original.type === "ADJUSTMENT" || original.values.overrideBase !== undefined;
  return (
    <OperationForm
      type={original.type}
      accounts={accounts}
      original={{ values: original.values, effectiveAt: item.effectiveAt, bookedValue: original.bookedValue }}
      submitLabel="Save correction"
      onSubmit={save}
      validateHeader={hasReason}
      header={
        <>
          <p>The original is reversed and this one takes its place. Both stay in the journal.</p>
          <TextField label="Why is it corrected?" value={reason} onChange={changeReason} errorMessage={reasonError} isRequired />
          {isReasonLost && <Alert tone="info" title="The journal does not show the original reason, so type it again below." />}
          {firstOpenDay !== undefined && (
            <Checkbox label={`If its date is locked, move it to the first open day, ${firstOpenDay}`} isSelected={redateIfLocked} onChange={setRedate} />
          )}
        </>
      }
      actions={
        <Button variant="ghost" onPress={onDone}>
          Cancel
        </Button>
      }
    />
  );
}
