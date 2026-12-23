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
      { label: "Dashboard", section: "", icon: DashboardIcon },
      { label: "Accounts", section: "/accounts", icon: AccountsIcon },
      { label: "New operation", section: "/operations/new", icon: OperationIcon },
      { label: "Journal", section: "/journal", icon: JournalIcon },
      { label: "Rates", section: "/rates", icon: RatesIcon },
      { label: "Assertions", section: "/assertions", icon: AssertionsIcon },
    ],
  },
  {
    heading: "Reports",
    items: [
      { label: "Net worth", section: "/reports/net-worth", icon: ReportsIcon },
      { label: "Income and expense", section: "/reports/income-expense", icon: ReportsIcon },
      { label: "Cash flow", section: "/reports/cash-flow", icon: ReportsIcon },
      { label: "Statement", section: "/reports/statement", icon: ReportsIcon },
      { label: "Net worth bridge", section: "/reports/bridge", icon: ReportsIcon },
    ],
  },
  {
    heading: "Administration",
    items: [
      { label: "Import and export", section: "/import-export", icon: TransferIcon },
      { label: "Settings", section: "/settings", icon: SettingsIcon },
      { label: "Audit", section: "/audit", icon: AuditIcon },
    ],
  },
];
