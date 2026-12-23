"use client";

import { ErrorState } from "@/components/ErrorState";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { formatInstant } from "@/lib/format";
import { submitErrorMessage } from "@/lib/forms/errors";
import { findingText } from "@/lib/integrity/findings";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { NOTE, RESULT } from "./styles";
import type { IntegrityResultProps } from "./types";
import { elsewhereText } from "./utils";

/** What the last integrity check says about one account. */
export function IntegrityResult({ check, account, currency }: IntegrityResultProps) {
  const { ledger } = useCurrentLedger();
  const { data, error } = check;
  const own = data?.findings.filter((finding) => finding.accountId === account.id) ?? [];
  const elsewhere = (data?.findings.length ?? 0) - own.length;
  return (
    <section aria-label="Last check of the books" className={RESULT}>
      {error !== null && <ErrorState title="The books could not be checked" message={submitErrorMessage(error)} />}
      {data === undefined && error === null && <p>The books have not been checked yet.</p>}
      {data !== undefined && own.length === 0 && <Alert tone="success" title={`Nothing wrong was found in ${account.label}, and every balance declared for it matches.`} />}
      {own.length > 0 && (
        <Alert tone="warning" title={`The books do not agree in ${account.label}`}>
          <ul>
            {own.map((finding, index) => (
              <li key={index}>{findingText(finding, currency, ledger.timezone)}</li>
            ))}
          </ul>
        </Alert>
      )}
      {elsewhere > 0 && <p className={NOTE}>{elsewhereText(elsewhere)}</p>}
      {data !== undefined && <p className={NOTE}>{`Checked ${formatInstant(new Date(check.dataUpdatedAt).toISOString(), ledger.timezone)}. Later changes are not included.`}</p>}
      <Button variant="secondary" isLoading={check.isFetching} onPress={() => void check.refetch()}>
        Check the books now
      </Button>
    </section>
  );
}
