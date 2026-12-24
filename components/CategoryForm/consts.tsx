import { CategoryIcon, COLOUR_BY_KEY } from "@/components/CategoryIcon";
import type { RadioOption } from "@/components/ui/RadioGroup";
import { CATEGORY_COLOUR_LABELS, CATEGORY_COLOURS, CATEGORY_ICON_LABELS, CATEGORY_ICONS } from "@/server/application/categories/consts";
import { HIDDEN_LABEL, SWATCH, SWATCH_DOT } from "./styles";
import type { CategoryValues } from "./types";

export const INITIAL_VALUES: CategoryValues = { name: "", icon: "other", colour: "neutral" };

export const ICON_OPTIONS: readonly RadioOption[] = CATEGORY_ICONS.map((icon) => ({
  value: icon,
  content: (
    <>
      <CategoryIcon icon={icon} colour="neutral" />
      <span className={HIDDEN_LABEL}>{CATEGORY_ICON_LABELS[icon]}</span>
    </>
  ),
}));

export const COLOUR_OPTIONS: readonly RadioOption[] = CATEGORY_COLOURS.map((colour) => ({
  value: colour,
  content: (
    <>
      <span aria-hidden="true" className={`${SWATCH} ${COLOUR_BY_KEY[colour].badge}`}>
        <span className={SWATCH_DOT} />
      </span>
      <span className={HIDDEN_LABEL}>{CATEGORY_COLOUR_LABELS[colour]}</span>
    </>
  ),
}));
