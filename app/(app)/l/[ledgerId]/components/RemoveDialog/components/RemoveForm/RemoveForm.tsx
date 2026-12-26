"use client";

import { Form } from "@/components/Form";
import { Alert } from "@/components/ui/Alert";
import { useRemoveForm } from "./hooks";
import type { RemoveFormProps } from "./types";

export function RemoveForm(props: RemoveFormProps) {
  const { form, warning, readOnlyReason } = useRemoveForm(props);
  return (
    <Form
      label="Anular movimiento"
      submitLabel="Anular movimiento"
      submitVariant="danger"
      onSubmit={() => void form.submit()}
      isSubmitting={form.isSubmitting}
      readOnlyReason={readOnlyReason}
      error={form.formError}
      belowZero={form.belowZero}
    >
      <p>El movimiento dejará de contar en sus saldos. No se borra: queda en el historial.</p>
      {warning !== undefined && <Alert tone="warning" title={warning} />}
    </Form>
  );
}
