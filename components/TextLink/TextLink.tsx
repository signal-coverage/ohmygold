import Link from "next/link";
import { LINK } from "./styles";
import type { TextLinkProps } from "./types";

export function TextLink({ href, children, ariaLabel }: TextLinkProps) {
  return (
    <Link href={href} className={LINK} aria-label={ariaLabel}>
      {children}
    </Link>
  );
}
