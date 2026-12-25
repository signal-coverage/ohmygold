"use client";

import { Form } from "@/components/Form";
import { Button } from "@/components/ui/Button";
import { useRemoveCategoryForm } from "./hooks";
import type { RemoveCategoryFormProps } from "./types";

export function RemoveCategoryForm(props: RemoveCategoryFormProps) {
  const { form, readOnlyReason } = useRemoveCategoryForm(props);
  return (
    <Form
      label="Eliminar categoría"
      submitLabel="Eliminar"
      submitVariant="danger"
      onSubmit={form.submit}
      isSubmitting={form.isSubmitting}
      readOnlyReason={readOnlyReason}
      error={form.formError}
      actions={
        <Button variant="ghost" onPress={props.onDone}>
          Cancelar
        </Button>
      }
    >
      <p>No tiene movimientos. Deja de ofrecerse al registrar uno, y su nombre queda libre.</p>
    </Form>
  );
}
