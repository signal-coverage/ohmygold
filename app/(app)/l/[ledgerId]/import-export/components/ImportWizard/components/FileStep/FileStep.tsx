"use client";

import { FileField } from "@/components/FileField";
import { Form } from "@/components/Form";
import { Checkbox } from "@/components/ui/Checkbox";
import { TextField } from "@/components/ui/TextField";
import { countText } from "@/lib/format";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_OPERATIONS, WORKBOOK_EXTENSION } from "@/lib/workbook/consts";
import { NOTE } from "./styles";
import type { FileStepProps } from "./types";
import { importAccess, uploadSchema } from "./utils";

export function FileStep({ draft, onCheck }: FileStepProps) {
  const current = useCurrentLedger();
  const { blockedReason, canReplace, replaceNote } = importAccess(current);
  const { values, errors, setField, submit, isSubmitting, formError } = useForm({ schema: uploadSchema(canReplace), initial: draft, onSubmit: onCheck });
  return (
    <Form label="Import a workbook" submitLabel="Check the file" onSubmit={submit} isSubmitting={isSubmitting} readOnlyReason={blockedReason} error={formError}>
      {blockedReason !== undefined && <p className={NOTE}>{blockedReason}</p>}
      <FileField
        label="Workbook"
        accept={WORKBOOK_EXTENSION}
        value={values.file}
        onChange={(file) => setField("file", file)}
        description={`An export or a filled-in template, at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MiB and ${countText(MAX_UPLOAD_OPERATIONS)} operations.`}
        errorMessage={errors.file}
        isRequired
      />
      <TextField label="Name of the new ledger" value={values.name} onChange={(name) => setField("name", name)} errorMessage={errors.name} isRequired />
      {canReplace && (
        <Checkbox
          label={`Replace ${current.ledger.name}`}
          description="Archives it once the new ledger is complete. You confirm this after seeing the report."
          isSelected={values.isReplacing}
          onChange={(isReplacing) => setField("isReplacing", isReplacing)}
        />
      )}
      {replaceNote !== undefined && <p className={NOTE}>{replaceNote}</p>}
    </Form>
  );
}
