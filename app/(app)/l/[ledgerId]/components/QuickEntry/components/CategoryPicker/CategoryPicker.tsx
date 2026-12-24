"use client";

import { CategoryIcon } from "@/components/CategoryIcon";
import { RadioGroup } from "@/components/ui/RadioGroup";
import { NAME, OPTION, OPTIONS } from "./styles";
import type { CategoryPickerProps } from "./types";

/** The categories as round icons to choose one from. */
export function CategoryPicker({ categories, value, errorMessage, onChange }: CategoryPickerProps) {
  const options = categories.map((category) => ({
    value: category.id,
    content: (
      <>
        <CategoryIcon name={category.name} />
        <span className={NAME}>{category.name}</span>
      </>
    ),
  }));
  return <RadioGroup label="Categoría" options={options} value={value} onChange={onChange} errorMessage={errorMessage} optionsClassName={OPTIONS} optionClassName={OPTION} />;
}
