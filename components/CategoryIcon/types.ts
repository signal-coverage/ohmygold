import type { Icon } from "@/components/icons";
import type { CategoryColourKey, CategoryIconKey } from "@/server/application/categories/consts";

export interface CategoryColour {
  /** The round background and the icon on it. */
  badge: string;
  /** The category's arc in a chart. */
  stroke: string;
}

export interface CategoryLook extends CategoryColour {
  Icon: Icon;
}

export interface CategoryIconProps {
  /** The category's name. Without one, or with a name no starter category has, the icon is the generic one. */
  name?: string;
  /** The category's own icon and colour. Together they win over everything else. */
  icon?: CategoryIconKey;
  colour?: CategoryColourKey;
  /** A movement between own accounts, drawn as one when it has no category of its own. */
  isMove?: boolean;
}
