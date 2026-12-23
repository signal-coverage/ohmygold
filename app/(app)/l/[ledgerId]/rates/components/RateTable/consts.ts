import type { Rate } from "../RatesScreen/types";

export const SOURCE_TYPES: Readonly<Record<Rate["sourceType"], string>> = { MANUAL: "Manual", IMPORTED: "Importado", API: "Automático" };
