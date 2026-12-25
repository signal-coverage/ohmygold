import type { Category } from "../../types";
import { movementsText } from "../../utils";

/** Why a category with movements stays, in the words the server would refuse with. */
export function inUseText({ name, movements }: Category): string {
  const pronoun = movements === 1 ? "Cámbiele" : "Cámbieles";
  return `La categoría «${name}» está en ${movementsText(movements)}. ${pronoun} la categoría antes de eliminarla.`;
}
