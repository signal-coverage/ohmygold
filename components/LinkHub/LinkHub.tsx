import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { CARD, HUB, LIST } from "./styles";
import type { LinkHubProps } from "./types";

/** A page that only leads to others. */
export function LinkHub({ title, links }: LinkHubProps) {
  return (
    <div className={HUB}>
      <PageHeader title={title} />
      <ul className={LIST}>
        {links.map(({ label, href }) => (
          <li key={href}>
            <Link href={href} className={CARD}>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
