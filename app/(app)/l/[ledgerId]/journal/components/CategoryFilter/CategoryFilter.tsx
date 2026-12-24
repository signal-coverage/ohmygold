"use client";

import { CategoryIcon } from "@/components/CategoryIcon";
import { Button } from "@/components/ui/Button";
import { FILTER, TEXT } from "./styles";
import type { CategoryFilterProps } from "./types";

/** Says that only one category's movements are listed, and lets that go. */
export function CategoryFilter({ category, onClear }: CategoryFilterProps) {
  return (
    <div className={FILTER}>
      {category !== undefined && <CategoryIcon icon={category.icon} colour={category.colour} />}
      <p className={TEXT}>{`Solo los movimientos vigentes de ${category === undefined ? "la categoría elegida" : `«${category.name}»`}.`}</p>
      <Button size="sm" variant="secondary" onPress={onClear}>
        Quitar filtro
      </Button>
    </div>
  );
}
