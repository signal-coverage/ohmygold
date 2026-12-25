// No imports: client code uses this module too.

/** The movement types that have a category list, one list per type. */
export const CATEGORY_TYPES = ["EXPENSE", "INCOME", "TRANSFER", "CONVERSION"] as const;
export const CATEGORY_ICONS = ["food", "transport", "utilities", "health", "house", "leisure", "salary", "income", "transfer", "other"] as const;
export const CATEGORY_COLOURS = ["orange", "sky", "amber", "rose", "violet", "pink", "emerald", "teal", "neutral"] as const;

export type CategoryType = (typeof CATEGORY_TYPES)[number];
export type CategoryIconKey = (typeof CATEGORY_ICONS)[number];
export type CategoryColourKey = (typeof CATEGORY_COLOURS)[number];

export const CATEGORY_NAME_MAX = 40;
/** The title of a movement with neither a note nor a category: only one recorded before the category was required. */
export const UNCATEGORIZED = "Sin categoría";

export const CATEGORY_ICON_LABELS: Record<CategoryIconKey, string> = {
  food: "Comida",
  transport: "Transporte",
  utilities: "Servicios",
  health: "Salud",
  house: "Hogar",
  leisure: "Ocio",
  salary: "Sueldo",
  income: "Ingreso",
  transfer: "Transferencia",
  other: "Otros",
};

export const CATEGORY_COLOUR_LABELS: Record<CategoryColourKey, string> = {
  orange: "Naranja",
  sky: "Celeste",
  amber: "Ámbar",
  rose: "Rosa",
  violet: "Violeta",
  pink: "Fucsia",
  emerald: "Esmeralda",
  teal: "Turquesa",
  neutral: "Gris",
};

export const isCategoryType = (type: string): type is CategoryType => (CATEGORY_TYPES as readonly string[]).includes(type);

/** NFC, so a name typed composed or decomposed is stored and measured the same. */
export const normalizeCategoryName = (name: string): string => name.normalize("NFC").trim().replace(/\s+/g, " ");

/** What makes two names the same name: case, extra spaces and Unicode composition do not count. */
export const categoryNameKey = (name: string): string => normalizeCategoryName(name).toLocaleLowerCase("es");
