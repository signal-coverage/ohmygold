import { LedgerBoundary } from "@/components/LedgerBoundary";

export default async function LedgerLayout({ children, params }: LayoutProps<"/l/[ledgerId]">) {
  const { ledgerId } = await params;
  return <LedgerBoundary ledgerId={ledgerId}>{children}</LedgerBoundary>;
}
