import Link from "next/link";
import { LINK } from "./styles";
import type { TextLinkProps } from "./types";

export function TextLink({ href, children }: TextLinkProps) {
  return (
    <Link href={href} className={LINK}>
      {children}
    </Link>
  );
}
