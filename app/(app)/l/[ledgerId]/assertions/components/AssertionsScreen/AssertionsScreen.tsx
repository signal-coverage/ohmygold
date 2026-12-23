"use client";

import { PageHeader } from "@/components/PageHeader";
import { QueryState } from "@/components/QueryState";
import { TextLink } from "@/components/TextLink";
import { Alert } from "@/components/ui/Alert";
import { holdingAccounts } from "@/lib/accounts/options";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ledgerPath } from "@/lib/ledger/routes";
import { trpc } from "@/lib/trpc/client";
import { AssertionForm } from "../AssertionForm";
import { SCREEN } from "./styles";

export function AssertionsScreen() {
  const { ledgerId } = useCurrentLedger();
  const accounts = trpc.account.list.useQuery({ ledgerId });
  return (
    <div className={SCREEN}>
      <PageHeader title="Balance assertions" description="Say what an account really held at a moment, from a statement or a count, and see whether the books agree. It moves no money." />
      <QueryState query={accounts} loadingLabel="Loading accounts" errorTitle="The accounts could not be loaded">
        {(list) =>
          holdingAccounts(list, ["ASSET", "LIABILITY"]).length === 0 ? (
            <Alert tone="info" title="There is no account to declare a balance for yet" action={<TextLink href={ledgerPath(ledgerId, "/accounts")}>Create an account</TextLink>} />
          ) : (
            <AssertionForm accounts={list} />
          )
        }
      </QueryState>
    </div>
  );
}
