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
      title="Exportar"
      description={`Todo lo registrado en ${ledger.name}: cuentas, categorías, tipos de cambio y operaciones, incluidas las anulaciones. No incluye miembros, configuración ni saldos declarados. Un libro con más de ${countText(MAX_UPLOAD_OPERATIONS)} operaciones se puede exportar, pero no volver a importar desde aquí.`}
    >
      <DownloadButton path={`/api/workbook/export?ledgerId=${ledgerId}`}>Exportar este libro</DownloadButton>
    </Card>
  );
}
