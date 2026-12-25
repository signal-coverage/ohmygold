import { isCurrentPath, ledgerPath } from "@/lib/ledger/routes";

export function isCurrentSection(pathname: string, ledgerId: string, covers: string[]): boolean {
  return covers.some((section) => isCurrentPath(pathname, ledgerPath(ledgerId, section)));
}
