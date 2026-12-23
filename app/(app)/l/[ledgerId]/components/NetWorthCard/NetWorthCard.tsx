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
import { valuationText } from "@/lib/format/valuation";

export function NetWorthCard({ report }: NetWorthCardProps) {
  const { ledgerId } = useCurrentLedger();
  return (
    <section aria-label="Patrimonio neto">
      <Card title="Patrimonio neto" footer={<TextLink href={ledgerPath(ledgerId, "/reports/net-worth")}>Ver cada cuenta</TextLink>}>
        <p className={TOTAL}>
          <LedgerAmount value={report.total} currency={report.displayCurrency} />
          {!report.complete && <Badge tone="warning">Incompleto</Badge>}
        </p>
        <ReportBasis rates={report.basis}>{`Valuado al ${valuationText(report.basis.valuation)} del ${formatInstant(report.asOf)}.`}</ReportBasis>
      </Card>
    </section>
  );
}
