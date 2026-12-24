"use client";

import { Form } from "@/components/Form";
import { Button } from "@/components/ui/Button";
import { RadioGroup } from "@/components/ui/RadioGroup";
import { TextField } from "@/components/ui/TextField";
import type { CategoryColourKey, CategoryIconKey } from "@/server/application/categories/consts";
import { COLOUR_OPTIONS, ICON_OPTIONS } from "./consts";
import { useCategoryForm } from "./hooks";
import { COLOUR_ROW, ICON_GRID, OPTION } from "./styles";
import type { CategoryFormProps } from "./types";

/** A category of one movement type's list, new or being changed: its name and how it looks. */
export function CategoryForm({ type, category, onSaved, onCancel }: CategoryFormProps) {
  const { form, readOnlyReason } = useCategoryForm({ type, category, onSaved });
  const { values, errors, setField } = form;
  const cancel = (
    <Button variant="ghost" onPress={onCancel}>
      Cancelar
    </Button>
  );
  return (
    <Form label={category === undefined ? "Nueva categoría" : "Editar categoría"} submitLabel="Guardar" onSubmit={form.submit} isSubmitting={form.isSubmitting} readOnlyReason={readOnlyReason} error={form.formError} actions={cancel}>
      <TextField label="Nombre" value={values.name} onChange={(name) => setField("name", name)} errorMessage={errors.name} isRequired />
      <RadioGroup
        label="Icono"
        options={ICON_OPTIONS}
        value={values.icon}
        onChange={(icon) => setField("icon", icon as CategoryIconKey)}
        optionsClassName={ICON_GRID}
        optionClassName={OPTION}
      />
      <RadioGroup
        label="Color"
        options={COLOUR_OPTIONS}
        value={values.colour}
        onChange={(colour) => setField("colour", colour as CategoryColourKey)}
        optionsClassName={COLOUR_ROW}
        optionClassName={OPTION}
      />
    </Form>
  );
}
