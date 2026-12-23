import type { Icon } from "@/components/icons";

export interface NavItem {
  label: string;
  /** The path under the ledger; empty for its dashboard. */
  section: string;
  icon: Icon;
}

export interface NavGroup {
  /** Names the group on screen and for screen readers. */
  heading?: string;
  items: readonly NavItem[];
}

export interface SidebarProps {
  id: string;
  ledgerId: string;
  isOpen: boolean;
  onNavigate: () => void;
}
