"use client";

import { ErrorState } from "@/components/ErrorState";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/Button";
import { submitErrorMessage } from "@/lib/forms/errors";
import { IntegrityReport } from "../IntegrityReport";
import { useAuditScreen } from "./hooks";
import { SCREEN } from "./styles";

export function AuditScreen() {
  const { check, accounts } = useAuditScreen();
  return (
    <div className={SCREEN}>
      <PageHeader
        title="Audit"
        description="Reads the whole ledger again and verifies it: every entry balances, every reversal mirrors its original, every declared balance matches and nobody altered the audit trail."
        actions={
          <Button isLoading={check.isFetching} onPress={() => void check.refetch()}>
            Check the books now
          </Button>
        }
      />
      {check.error !== null && <ErrorState title="The books could not be checked" message={submitErrorMessage(check.error)} />}
      {check.error === null && check.data === undefined && <p>The books have not been checked yet.</p>}
      {check.error === null && check.data !== undefined && <IntegrityReport report={check.data} checkedAt={new Date(check.dataUpdatedAt).toISOString()} accounts={accounts} />}
    </div>
  );
}
