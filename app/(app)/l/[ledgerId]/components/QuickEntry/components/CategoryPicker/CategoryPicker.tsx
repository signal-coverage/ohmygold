"use client";

import { CategoryIcon } from "@/components/CategoryIcon";
import { Button } from "@/components/ui/Button";
import { RadioGroup } from "@/components/ui/RadioGroup";
import { EMPTY_TEXTS } from "./consts";
import { EMPTY, NAME, OPTION, OPTIONS, PICKER } from "./styles";
import type { CategoryPickerProps } from "./types";

/** The categories as round icons to choose one from, and a way to add one. */
export function CategoryPicker({ type, categories, value, errorMessage, onChange, onNew, readOnlyReason }: CategoryPickerProps) {
  const options = categories.map((category) => ({
    value: category.id,
    content: (
      <>
        <CategoryIcon icon={category.icon} colour={category.colour} />
        <span className={NAME}>{category.name}</span>
      </>
    ),
  }));
  return (
    <div className={PICKER}>
      <RadioGroup label="Categoría" options={options} value={value} onChange={onChange} errorMessage={errorMessage} optionsClassName={OPTIONS} optionClassName={OPTION} />
      {categories.length === 0 && <p className={EMPTY}>{EMPTY_TEXTS[type]}</p>}
      <Button variant="ghost" size="sm" disabledReason={readOnlyReason} onPress={onNew}>
        + Nueva
      </Button>
    </div>
  );
}
