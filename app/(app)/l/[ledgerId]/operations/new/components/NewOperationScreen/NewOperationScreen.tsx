"use client";

import { OperationForm } from "@/components/OperationForm";
import { PageHeader } from "@/components/PageHeader";
import { QueryState } from "@/components/QueryState";
import { TextLink } from "@/components/TextLink";
import { Alert } from "@/components/ui/Alert";
import { holdingAccounts } from "@/lib/accounts/options";
import { DuplicateWarning } from "../DuplicateWarning";
import { OperationTypePicker } from "../OperationTypePicker";
import { useNewOperation } from "./hooks";
import { SCREEN } from "./styles";

export function NewOperationScreen() {
  const { accounts, type, changeType, record, recorded, accountsPath, journalPath } = useNewOperation();
  return (
    <div className={SCREEN}>
      <PageHeader title="New operation" description="Once recorded, an operation is never edited: you reverse it or correct it from the journal." />
      {recorded?.warnings.length === 0 && (
        <Alert tone="success" title="Operation recorded" action={<TextLink href={journalPath}>Open the journal</TextLink>} />
      )}
      {recorded !== undefined && recorded.warnings.length > 0 && <DuplicateWarning journalPath={journalPath} />}
      <QueryState query={accounts} loadingLabel="Loading accounts" errorTitle="The accounts could not be loaded">
        {(list) =>
          holdingAccounts(list, ["ASSET", "LIABILITY"]).length === 0 ? (
            <Alert tone="info" title="There is no account to record in yet" action={<TextLink href={accountsPath}>Create an account</TextLink>}>
              An operation moves money in or out of an account, such as a bank account or cash.
            </Alert>
          ) : (
            <OperationTypePicker type={type} onChange={changeType}>
              <OperationForm key={type} type={type} accounts={list} submitLabel="Record operation" onSubmit={record} />
            </OperationTypePicker>
          )
        }
      </QueryState>
    </div>
  );
}
