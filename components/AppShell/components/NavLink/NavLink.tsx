"use client";

import Link from "next/link";
import { ICON, navLink } from "./styles";
import type { NavLinkProps } from "./types";

export function NavLink({ children, href, icon: Icon, isCurrent, onNavigate }: NavLinkProps) {
  return (
    <Link href={href} aria-current={isCurrent ? "page" : undefined} className={navLink({ isCurrent })} onClick={onNavigate}>
      <Icon aria-hidden="true" className={ICON} />
      {children}
    </Link>
  );
}
