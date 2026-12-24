import { COLOUR_BY_KEY, ICON_BY_KEY, MOVE_LOOK, NO_CATEGORY_LOOK, OWN_COLOURS, STARTER_LOOKS } from "./consts";
import type { CategoryIconProps, CategoryLook } from "./types";

/**
 * How a category looks everywhere: as its icon and colour say, else as a move, else by its name, which always looks the
 * same.
 */
export function categoryLook({ name, icon, colour, isMove = false }: CategoryIconProps): CategoryLook {
  if (icon !== undefined && colour !== undefined) return { Icon: ICON_BY_KEY[icon], ...COLOUR_BY_KEY[colour] };
  if (isMove) return MOVE_LOOK;
  if (name === undefined) return NO_CATEGORY_LOOK;
  const starter = STARTER_LOOKS.get(name);
  if (starter !== undefined) return starter;
  const sum = [...name].reduce((total, letter) => total + letter.codePointAt(0)!, 0);
  return { Icon: NO_CATEGORY_LOOK.Icon, ...OWN_COLOURS[sum % OWN_COLOURS.length]! };
}
