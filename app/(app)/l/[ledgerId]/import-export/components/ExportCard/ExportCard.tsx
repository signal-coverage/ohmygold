"use client";

import { DownloadButton } from "@/components/DownloadButton";
import { Card } from "@/components/ui/Card";
import { countText } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { MAX_UPLOAD_OPERATIONS } from "@/lib/workbook/consts";

export function ExportCard() {
  const { ledger, ledgerId } = useCurrentLedger();
  return (
    <Card
      title="Export"
      description={`Everything recorded in ${ledger.name}: accounts, rates and operations, reversals included. Members, settings and balance assertions are left out. A ledger with more than ${countText(MAX_UPLOAD_OPERATIONS)} operations can be exported, but not imported again from here.`}
    >
      <DownloadButton path={`/api/workbook/export?ledgerId=${ledgerId}`}>Export this ledger</DownloadButton>
    </Card>
  );
}
