import { DashboardIcon, JournalIcon, ReportsIcon, SettingsIcon } from "@/components/icons";
import type { NavItem } from "./types";

export const CONTENT_ID = "content";

export const NAV_ITEMS: readonly NavItem[] = [
  { label: "Inicio", section: "", icon: DashboardIcon, covers: [""] },
  { label: "Movimientos", section: "/journal", icon: JournalIcon, covers: ["/journal", "/operations"] },
  { label: "Reportes", section: "/reports", icon: ReportsIcon, covers: ["/reports"] },
  {
    label: "Ajustes",
    section: "/preferences",
    icon: SettingsIcon,
    covers: ["/preferences", "/accounts", "/categories", "/rates", "/assertions", "/audit", "/import-export", "/settings"],
  },
];
