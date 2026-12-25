export interface FlowTileProps {
  label: "Gastos" | "Ingresos";
  currency: string;
  amount: string;
  /** The same figure month by month, oldest first. */
  trend: readonly string[];
  isIncome?: boolean;
}
