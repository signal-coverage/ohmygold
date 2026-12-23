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
          title="The bridge does not reconcile"
          message={`The parts do not add up to the change in net worth in ${functionalCurrency}, so no figure is shown. Something is wrong in the books.`}
        />
        <TextLink href={ledgerPath(ledgerId, "/audit")}>Check the books</TextLink>
      </>
    );
  }
  return (
    <>
      <IncompleteBanner unvalued={bridge.unvalued} into={[functionalCurrency, bridge.currency]} />
      {reconciliation === "HOLDS" && (
        <Alert tone="success" title="Books reconcile (functional currency)">
          {`In ${functionalCurrency}, the parts add up exactly to the change in net worth.`}
          {bridge.currency !== functionalCurrency && ` In ${bridge.currency}, the translation difference is what remains after converting each part at its own date.`}
        </Alert>
      )}
      {reconciliation === "PARTIAL" && (
        <Alert tone="info" title="Reconciliation shown for the valued part only">
          The figures marked Incomplete leave out what could not be valued, so they may not add up to the change in net worth.
        </Alert>
      )}
      {reconciliation === "UNKNOWN" && (
        <Alert tone="warning" title="Whether the books reconcile could not be checked">
          It needs the value of every holding.
        </Alert>
      )}
      <BridgeTable bridge={bridge} />
    </>
  );
}
