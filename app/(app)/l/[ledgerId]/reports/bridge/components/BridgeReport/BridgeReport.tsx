"use client";

import { ErrorState } from "@/components/ErrorState";
import { IncompleteBanner } from "@/components/IncompleteBanner";
import { TextLink } from "@/components/TextLink";
import { Alert } from "@/components/ui/Alert";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ledgerPath } from "@/lib/ledger/routes";
import { BridgeTable } from "../BridgeTable";
import type { BridgeReportProps } from "./types";
import { reconciliationOf } from "./utils";

/** The bridge, or only the news that it does not hold: a figure that does not add up is never shown. */
export function BridgeReport({ bridge }: BridgeReportProps) {
  const { ledgerId, ledger } = useCurrentLedger();
  const { functionalCurrency } = ledger;
  const reconciliation = reconciliationOf(bridge);
  if (reconciliation === "BROKEN") {
    return (
      <>
        <ErrorState
          title="La conciliación no cierra"
          message={`Las partes no suman la variación del patrimonio neto en ${functionalCurrency}, así que no se muestra ninguna cifra. Algo está mal en la contabilidad.`}
        />
        <TextLink href={ledgerPath(ledgerId, "/audit")}>Verificar la contabilidad</TextLink>
      </>
    );
  }
  return (
    <>
      <IncompleteBanner unvalued={bridge.unvalued} into={[functionalCurrency, bridge.currency]} />
      {reconciliation === "HOLDS" && (
        <Alert tone="success" title="La contabilidad cierra (moneda funcional)">
          {`En ${functionalCurrency}, las partes suman exactamente la variación del patrimonio neto.`}
          {bridge.currency !== functionalCurrency && ` En ${bridge.currency}, la diferencia de conversión es lo que queda después de convertir cada parte a su propia fecha.`}
        </Alert>
      )}
      {reconciliation === "PARTIAL" && (
        <Alert tone="info" title="Se muestra la conciliación solo de la parte valuada">
          Las cifras marcadas como Incompleto dejan fuera lo que no se pudo valuar, así que pueden no sumar la variación del patrimonio neto.
        </Alert>
      )}
      {reconciliation === "UNKNOWN" && (
        <Alert tone="warning" title="No se pudo comprobar si la contabilidad cierra">
          Hace falta el valor de todas las tenencias.
        </Alert>
      )}
      <BridgeTable bridge={bridge} />
    </>
  );
}
