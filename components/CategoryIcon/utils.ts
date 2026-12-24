import { NO_CATEGORY_LOOK, OWN_COLOURS, STARTER_LOOKS } from "./consts";
import type { CategoryLook } from "./types";

/** How a category looks everywhere. The same name always looks the same. */
export function categoryLook(name: string | undefined): CategoryLook {
  if (name === undefined) return NO_CATEGORY_LOOK;
  const starter = STARTER_LOOKS.get(name);
  if (starter !== undefined) return starter;
  const sum = [...name].reduce((total, letter) => total + letter.codePointAt(0)!, 0);
  return { Icon: NO_CATEGORY_LOOK.Icon, ...OWN_COLOURS[sum % OWN_COLOURS.length]! };
}
