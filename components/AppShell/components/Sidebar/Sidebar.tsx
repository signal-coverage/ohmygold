"use client";

import { usePathname } from "next/navigation";
import { isCurrentPath, ledgerPath } from "@/lib/ledger/routes";
import { NavLink } from "../NavLink";
import { NAV_GROUPS } from "./consts";
import { HEADING, LIST, sidebar } from "./styles";
import type { SidebarProps } from "./types";

export function Sidebar({ id, ledgerId, isOpen, onNavigate }: SidebarProps) {
  const pathname = usePathname();
  return (
    <nav id={id} aria-label="Ledger" className={sidebar({ isOpen })}>
      {NAV_GROUPS.map((group) => (
        <div key={group.heading ?? "main"}>
          {group.heading !== undefined && (
            <p aria-hidden="true" className={HEADING}>
              {group.heading}
            </p>
          )}
          <ul aria-label={group.heading} className={LIST}>
            {group.items.map((item) => {
              const href = ledgerPath(ledgerId, item.section);
              return (
                <li key={item.section}>
                  <NavLink href={href} icon={item.icon} isCurrent={isCurrentPath(pathname, href)} onNavigate={onNavigate}>
                    {item.label}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
