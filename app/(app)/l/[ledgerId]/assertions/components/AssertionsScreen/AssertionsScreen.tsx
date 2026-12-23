"use client";

import { PageHeader } from "@/components/PageHeader";
import { QueryState } from "@/components/QueryState";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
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
        {(list) => <AssertionForm accounts={list} />}
      </QueryState>
    </div>
  );
}
