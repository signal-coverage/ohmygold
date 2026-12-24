"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLedgerIdParam } from "@/lib/ledger/currentLedger";
import { ledgerPath } from "@/lib/ledger/routes";
import { NAV_ITEMS } from "../../consts";
import { ICON, LIST, NAV, navButton } from "./styles";
import { isCurrentSection } from "./utils";

/** The sections of the ledger being read. Nothing outside a ledger. */
export function NavBar() {
  const ledgerId = useLedgerIdParam();
  const pathname = usePathname();
  if (ledgerId === undefined) return null;
  return (
    <nav aria-label="Libro" className={NAV}>
      <ul className={LIST}>
        {NAV_ITEMS.map(({ label, section, icon: Icon, covers }) => {
          const isCurrent = isCurrentSection(pathname, ledgerId, covers);
          return (
            <li key={section}>
              <Link href={ledgerPath(ledgerId, section)} aria-label={label} title={label} aria-current={isCurrent ? "page" : undefined} className={navButton({ isCurrent })}>
                <Icon aria-hidden="true" className={ICON} />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
