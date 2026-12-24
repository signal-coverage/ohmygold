import type { Icon } from "@/components/icons";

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
  /** A movement between own accounts has no category. */
  isMove?: boolean;
}
