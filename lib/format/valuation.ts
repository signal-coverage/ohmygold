const TEXTS = {
  "closing rate": "tipo de cambio de cierre",
  "rate at each entry date": "tipo de cambio de la fecha de cada asiento",
} as const;

export function valuationText(valuation: keyof typeof TEXTS): string {
  return TEXTS[valuation];
}
