import type { Icon } from "@/components/icons";

export interface NavLinkProps {
  children: string;
  href: string;
  icon: Icon;
  isCurrent: boolean;
  onNavigate: () => void;
}
