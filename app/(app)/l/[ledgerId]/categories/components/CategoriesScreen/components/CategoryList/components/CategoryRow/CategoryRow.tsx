import { CategoryIcon } from "@/components/CategoryIcon";
import { Button } from "@/components/ui/Button";
import { movementsText } from "../../../../utils";
import { MovementsLink } from "../../../MovementsLink";
import { ACTIONS, MOVEMENTS, NAME, ROW, TEXT } from "./styles";
import type { CategoryRowProps } from "./types";

export function CategoryRow({ category, readOnlyReason, onEdit, onRemove }: CategoryRowProps) {
  return (
    <li className={ROW}>
      <CategoryIcon icon={category.icon} colour={category.colour} />
      <span className={TEXT}>
        <span className={NAME}>{category.name}</span>
        <span className={MOVEMENTS}>{movementsText(category.movements)}</span>
      </span>
      <span className={ACTIONS}>
        {category.movements > 0 && <MovementsLink category={category} />}
        <Button size="sm" variant="ghost" ariaLabel={`Editar ${category.name}`} disabledReason={readOnlyReason} onPress={() => onEdit(category)}>
          Editar
        </Button>
        <Button size="sm" variant="ghost" ariaLabel={`Eliminar ${category.name}`} disabledReason={readOnlyReason} onPress={() => onRemove(category)}>
          Eliminar
        </Button>
      </span>
    </li>
  );
}
