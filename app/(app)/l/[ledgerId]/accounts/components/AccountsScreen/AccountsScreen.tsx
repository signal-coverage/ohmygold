"use client";

import { PageHeader } from "@/components/PageHeader";
import { QueryState } from "@/components/QueryState";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Modal } from "@/components/ui/Modal";
import { AccountForm } from "../AccountForm";
import { AccountTree } from "../AccountTree";
import { useAccountsScreen } from "./hooks";
import { SCREEN } from "./styles";

export function AccountsScreen() {
  const { accounts, readOnlyReason, showClosed, setShowClosed, creation } = useAccountsScreen();
  return (
    <div className={SCREEN}>
      <PageHeader
        title="Accounts"
        description="Where your money is, and the categories it comes from and goes to."
        actions={
          <Button onPress={() => creation.open(true)} disabledReason={readOnlyReason}>
            New account
          </Button>
        }
      />
      <QueryState query={accounts} loadingLabel="Loading accounts" errorTitle="The accounts could not be loaded">
        {(list) => (
          <>
            <Checkbox label="Show closed accounts" isSelected={showClosed} onChange={setShowClosed} />
            <AccountTree accounts={list} showClosed={showClosed} />
            <Modal title="New account" isOpen={creation.subject !== undefined} onClose={creation.close}>
              <AccountForm accounts={list} onDone={creation.close} />
            </Modal>
          </>
        )}
      </QueryState>
    </div>
  );
}
