"use client";

import { Form } from "@/components/Form";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { countText } from "@/lib/format";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ImportFailed } from "../ImportFailed";
import { NOT_CARRIED_OVER } from "./consts";
import { LIST } from "./styles";
import type { ReplaceConfirmProps } from "./types";
import { replaceSchema } from "./utils";

/** Never read-only: after a lost reply the ledger may already be archived, and sending the same import again is how to find out. */
export function ReplaceConfirm({ lastSeq, fileEntries, onConfirm, onBack }: ReplaceConfirmProps) {
  const { name } = useCurrentLedger().ledger;
  const ledgerEntries = BigInt(lastSeq);
  const form = useForm({ schema: replaceSchema(name), initial: { name: "" }, onSubmit: onConfirm });
  return (
    <Form
      label="Import and replace"
      submitLabel="Import and replace"
      submitVariant="danger"
      onSubmit={form.submit}
      isSubmitting={form.isSubmitting}
      error={form.formError !== undefined && <ImportFailed reason={form.formError} />}
      actions={
        <Button variant="ghost" isDisabled={form.isSubmitting} onPress={onBack}>
          Choose another file
        </Button>
      }
    >
      <p>{`Current ledger: ${countText(ledgerEntries)} entries · File: ${countText(fileEntries)} entries`}</p>
      {BigInt(fileEntries) < ledgerEntries && (
        <Alert tone="warning" title="The file may be older than the ledger">
          The file has fewer entries than the current ledger; replacing will archive entries the file does not contain.
        </Alert>
      )}
      <p>{`The new ledger is created first. Then ${name} is archived: it can still be read, but never changed again. Nothing is deleted. If ${name} changes before that, it is left as it is.`}</p>
      <div>
        <p>The new ledger will not have these:</p>
        <ul aria-label="Not carried over" className={LIST}>
          {NOT_CARRIED_OVER.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      <TextField
        label="Name of the ledger to replace"
        value={form.values.name}
        onChange={(value) => form.setField("name", value)}
        description={`Type "${name}" to confirm.`}
        errorMessage={form.errors.name}
        isRequired
      />
    </Form>
  );
}
