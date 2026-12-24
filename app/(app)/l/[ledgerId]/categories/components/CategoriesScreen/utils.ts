import { countText } from "@/lib/format";

export function movementsText(movements: number): string {
  return movements === 1 ? "1 movimiento" : `${countText(movements)} movimientos`;
}
