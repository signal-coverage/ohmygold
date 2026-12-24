import { MOVE_LOOK } from "./consts";
import { BADGE, ICON } from "./styles";
import type { CategoryIconProps } from "./types";
import { categoryLook } from "./utils";

/** A category's round icon. Decoration: whatever shows it also says the category in words. */
export function CategoryIcon({ name, isMove = false }: CategoryIconProps) {
  const { Icon, badge } = isMove ? MOVE_LOOK : categoryLook(name);
  return (
    <span aria-hidden="true" className={`${BADGE} ${badge}`}>
      <Icon className={ICON} />
    </span>
  );
}
