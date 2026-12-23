"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { ReportBasis } from "@/components/ReportBasis";
import { TextLink } from "@/components/TextLink";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { formatInstant } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ledgerPath } from "@/lib/ledger/routes";
import { TOTAL } from "./styles";
import type { NetWorthCardProps } from "./types";

export function NetWorthCard({ report }: NetWorthCardProps) {
  const { ledgerId, ledger } = useCurrentLedger();
  return (
    <section aria-label="Net worth">
      <Card title="Net worth" footer={<TextLink href={ledgerPath(ledgerId, "/reports/net-worth")}>See each account</TextLink>}>
        <p className={TOTAL}>
          <LedgerAmount value={report.total} currency={report.displayCurrency} />
          {!report.complete && <Badge tone="warning">Incomplete</Badge>}
        </p>
        <ReportBasis rates={report.basis}>{`Valued at the ${report.basis.valuation} of ${formatInstant(report.asOf, ledger.timezone)}.`}</ReportBasis>
      </Card>
    </section>
  );
}
