import { FoodIcon, HealthIcon, HouseIcon, IncomeIcon, LeisureIcon, OtherIcon, SalaryIcon, TransferIcon, TransportIcon, UtilitiesIcon, type Icon } from "@/components/icons";
import type { CategoryColourKey, CategoryIconKey } from "@/server/application/categories/consts";
import type { CategoryColour, CategoryLook } from "./types";

// Whole class names, so Tailwind finds them.
const ORANGE: CategoryColour = { badge: "bg-orange-500/15 text-orange-600", stroke: "stroke-orange-500" };
const SKY: CategoryColour = { badge: "bg-sky-500/15 text-sky-600", stroke: "stroke-sky-500" };
const AMBER: CategoryColour = { badge: "bg-amber-500/15 text-amber-600", stroke: "stroke-amber-500" };
const ROSE: CategoryColour = { badge: "bg-rose-500/15 text-rose-600", stroke: "stroke-rose-500" };
const VIOLET: CategoryColour = { badge: "bg-violet-500/15 text-violet-600", stroke: "stroke-violet-500" };
const PINK: CategoryColour = { badge: "bg-pink-500/15 text-pink-600", stroke: "stroke-pink-500" };
const EMERALD: CategoryColour = { badge: "bg-emerald-500/15 text-emerald-600", stroke: "stroke-emerald-500" };
const TEAL: CategoryColour = { badge: "bg-teal-500/15 text-teal-600", stroke: "stroke-teal-500" };
const NEUTRAL: CategoryColour = { badge: "bg-slate-500/15 text-slate-600", stroke: "stroke-slate-400" };

/** The icons a category can be given. */
export const ICON_BY_KEY: Readonly<Record<CategoryIconKey, Icon>> = {
  food: FoodIcon,
  transport: TransportIcon,
  utilities: UtilitiesIcon,
  health: HealthIcon,
  house: HouseIcon,
  leisure: LeisureIcon,
  salary: SalaryIcon,
  income: IncomeIcon,
  transfer: TransferIcon,
  other: OtherIcon,
};

/** The colours a category can be given. */
export const COLOUR_BY_KEY: Readonly<Record<CategoryColourKey, CategoryColour>> = {
  orange: ORANGE,
  sky: SKY,
  amber: AMBER,
  rose: ROSE,
  violet: VIOLET,
  pink: PINK,
  emerald: EMERALD,
  teal: TEAL,
  neutral: NEUTRAL,
};

/** Looks for common category names, used by what carries no icon and colour of its own. */
export const STARTER_LOOKS: ReadonlyMap<string, CategoryLook> = new Map([
  ["Comida", { Icon: FoodIcon, ...ORANGE }],
  ["Transporte", { Icon: TransportIcon, ...SKY }],
  ["Servicios", { Icon: UtilitiesIcon, ...AMBER }],
  ["Salud", { Icon: HealthIcon, ...ROSE }],
  ["Hogar", { Icon: HouseIcon, ...VIOLET }],
  ["Ocio", { Icon: LeisureIcon, ...PINK }],
  ["Otros", { Icon: OtherIcon, ...NEUTRAL }],
  ["Sueldo", { Icon: SalaryIcon, ...EMERALD }],
  ["Otros ingresos", { Icon: IncomeIcon, ...TEAL }],
]);

/** What a category of the user's own takes one of, by its name. */
export const OWN_COLOURS: readonly CategoryColour[] = [ORANGE, SKY, AMBER, ROSE, VIOLET, PINK, EMERALD, TEAL];

export const MOVE_LOOK: CategoryLook = { Icon: TransferIcon, ...NEUTRAL };
export const NO_CATEGORY_LOOK: CategoryLook = { Icon: OtherIcon, ...NEUTRAL };
