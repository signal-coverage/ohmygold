export const COLUMNS = [
  { id: "opening", header: "Saldo inicial" },
  { id: "inflow", header: "Entradas" },
  { id: "outflow", header: "Salidas" },
  { id: "net", header: "Neto", signDisplay: "always" },
  { id: "conversions", header: "Conversiones", signDisplay: "always" },
  { id: "adjustments", header: "Ajustes y saldos iniciales", signDisplay: "always" },
  { id: "closing", header: "Saldo final" },
] as const;
