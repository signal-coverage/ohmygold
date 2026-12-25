"use client";

import { Select } from "@/components/ui/Select";
import { categoriesFor } from "../../utils";
import { NoCategories } from "../NoCategories";
import type { CategoryFieldProps } from "./types";

/** What the operation was for: one category of the list of its type. */
export function CategoryField({ form, book, type }: CategoryFieldProps) {
  const categories = categoriesFor(type, book);
  return (
    <Select
      label="Categoría"
      options={categories.map(({ id, name }) => ({ value: id, label: name }))}
      value={form.values.categoryId}
      onChange={(id) => form.setField("categoryId", id)}
      description={categories.length === 0 ? <NoCategories /> : undefined}
      errorMessage={form.errors.categoryId}
      isRequired
    />
  );
}
