import type { Metadata } from "next";
import { LedgerForm } from "@/components/LedgerForm";
import { PageHeader } from "@/components/PageHeader";
import { PAGE } from "./styles";

export const metadata: Metadata = { title: "New ledger" };

export default function NewLedgerPage() {
  return (
    <div className={PAGE}>
      <PageHeader title="New ledger" description="A ledger is one set of books: its own accounts, rates and operations." />
      <LedgerForm />
    </div>
  );
}
