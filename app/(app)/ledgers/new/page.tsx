import type { Metadata } from "next";
import { LedgerForm } from "@/components/LedgerForm";
import { PageHeader } from "@/components/PageHeader";
import { TextLink } from "@/components/TextLink";
import { PAGE } from "./styles";

export const metadata: Metadata = { title: "New ledger" };

export default function NewLedgerPage() {
  return (
    <div className={PAGE}>
      <PageHeader title="New ledger" description="A ledger is one set of books: its own accounts, rates and operations." actions={<TextLink href="/templates">Workbook template</TextLink>} />
      <LedgerForm />
    </div>
  );
}
