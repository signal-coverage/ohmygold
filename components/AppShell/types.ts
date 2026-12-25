import type { ReactNode } from "react";
import type { Icon } from "@/components/icons";

export interface AppShellProps {
  children: ReactNode;
}

export interface NavItem {
  label: "Inicio" | "Movimientos" | "Reportes" | "Ajustes";
  /** The path under the ledger; empty for its home. */
  section: string;
  icon: Icon;
  /** The sections reached from this one, itself included: reading any of them marks it as current. */
  covers: string[];
}
