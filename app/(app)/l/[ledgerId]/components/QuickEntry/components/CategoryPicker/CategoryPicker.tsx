"use client";

import { useId } from "react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { ERROR, LEGEND, NAME, OPTION, OPTIONS, PICKER, RADIO } from "./styles";
import type { CategoryPickerProps } from "./types";

/** The categories as round icons. Native radios underneath, so the keyboard and screen readers work as usual. */
export function CategoryPicker({ categories, value, errorMessage, onChange }: CategoryPickerProps) {
  // Its own group of radios, even beside a copy of itself on a page kept alive.
  const name = useId();
  const errorId = useId();
  return (
    <fieldset className={PICKER} aria-describedby={errorMessage === undefined ? undefined : errorId}>
      <legend className={LEGEND}>Categoría</legend>
      <div className={OPTIONS}>
        {categories.map((category) => (
          <label key={category.id} className={OPTION}>
            <input type="radio" name={name} value={category.id} checked={value === category.id} onChange={() => onChange(category.id)} className={RADIO} />
            <CategoryIcon name={category.name} />
            <span className={NAME}>{category.name}</span>
          </label>
        ))}
      </div>
      {errorMessage !== undefined && (
        <p id={errorId} className={ERROR}>
          {errorMessage}
        </p>
      )}
    </fieldset>
  );
}
