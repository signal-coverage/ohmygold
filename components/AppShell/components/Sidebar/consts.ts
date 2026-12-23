import {
  AccountsIcon,
  AssertionsIcon,
  AuditIcon,
  DashboardIcon,
  JournalIcon,
  OperationIcon,
  RatesIcon,
  ReportsIcon,
  SettingsIcon,
  TransferIcon,
} from "@/components/icons";
import type { NavGroup } from "./types";

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    items: [
      { label: "Panel", section: "", icon: DashboardIcon },
      { label: "Cuentas", section: "/accounts", icon: AccountsIcon },
      { label: "Nueva operación", section: "/operations/new", icon: OperationIcon },
      { label: "Diario", section: "/journal", icon: JournalIcon },
      { label: "Tipos de cambio", section: "/rates", icon: RatesIcon },
      { label: "Saldos declarados", section: "/assertions", icon: AssertionsIcon },
    ],
  },
  {
    heading: "Informes",
    items: [
      { label: "Patrimonio neto", section: "/reports/net-worth", icon: ReportsIcon },
      { label: "Ingresos y gastos", section: "/reports/income-expense", icon: ReportsIcon },
      { label: "Flujo de fondos", section: "/reports/cash-flow", icon: ReportsIcon },
      { label: "Extracto", section: "/reports/statement", icon: ReportsIcon },
      { label: "Variación del patrimonio", section: "/reports/bridge", icon: ReportsIcon },
    ],
  },
  {
    heading: "Administración",
    items: [
      { label: "Importar y exportar", section: "/import-export", icon: TransferIcon },
      { label: "Configuración", section: "/settings", icon: SettingsIcon },
      { label: "Auditoría", section: "/audit", icon: AuditIcon },
    ],
  },
];
