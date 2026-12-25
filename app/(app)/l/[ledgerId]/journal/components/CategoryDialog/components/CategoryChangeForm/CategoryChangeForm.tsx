"use client";

import { Form } from "@/components/Form";
import { NoCategories } from "@/components/OperationForm";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { useCategoryChange } from "./hooks";
import type { CategoryChangeFormProps } from "./types";

/** One category of the list of the movement's type. */
export function CategoryChangeForm({ item, categories, onDone }: CategoryChangeFormProps) {
  const { form, options, readOnlyReason } = useCategoryChange({ item, categories, onDone });
  return (
    <Form
      label="Cambiar categoría"
      submitLabel="Guardar categoría"
      onSubmit={() => void form.submit()}
      isSubmitting={form.isSubmitting}
      readOnlyReason={readOnlyReason}
      error={form.formError}
      actions={
        <Button variant="ghost" onPress={onDone}>
          Cancelar
        </Button>
      }
    >
      <Select
        label="Categoría"
        options={options}
        value={form.values.categoryId}
        onChange={(id) => form.setField("categoryId", id)}
        description={options.length === 0 ? <NoCategories /> : undefined}
        errorMessage={form.errors.categoryId}
        isRequired
      />
    </Form>
  );
}
