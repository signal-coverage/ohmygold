import { COLOUR_BY_KEY, ICON_BY_KEY, MOVE_LOOK, NO_CATEGORY_LOOK } from "./consts";
import type { CategoryIconProps, CategoryLook } from "./types";

/** How a category looks everywhere: as its icon and colour say. Without them, as a move or as nothing in particular. */
export function categoryLook({ icon, colour, isMove = false }: CategoryIconProps): CategoryLook {
  if (icon !== undefined && colour !== undefined) return { Icon: ICON_BY_KEY[icon], ...COLOUR_BY_KEY[colour] };
  return isMove ? MOVE_LOOK : NO_CATEGORY_LOOK;
}
