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
      label="Importar y reemplazar"
      submitLabel="Importar y reemplazar"
      submitVariant="danger"
      onSubmit={form.submit}
      isSubmitting={form.isSubmitting}
      error={form.formError !== undefined && <ImportFailed reason={form.formError} />}
      actions={
        <Button variant="ghost" isDisabled={form.isSubmitting} onPress={onBack}>
          Elegir otro archivo
        </Button>
      }
    >
      <p>{`Libro actual: ${countText(ledgerEntries)} asientos · Archivo: ${countText(fileEntries)} asientos`}</p>
      {BigInt(fileEntries) < ledgerEntries && (
        <Alert tone="warning" title="El archivo puede ser más antiguo que el libro">
          El archivo tiene menos asientos que el libro actual; al reemplazarlo se archivarán asientos que el archivo no contiene.
        </Alert>
      )}
      <p>{`Primero se crea el libro nuevo. Después se archiva ${name}: todavía se podrá leer, pero no volver a modificar. No se borra nada. Si ${name} cambia antes, queda como está.`}</p>
      <div>
        <p>El libro nuevo no tendrá lo siguiente:</p>
        <ul aria-label="No se traslada" className={LIST}>
          {NOT_CARRIED_OVER.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      <TextField
        label="Nombre del libro a reemplazar"
        value={form.values.name}
        onChange={(value) => form.setField("name", value)}
        description={`Escriba "${name}" para confirmar.`}
        errorMessage={form.errors.name}
        isRequired
      />
    </Form>
  );
}
