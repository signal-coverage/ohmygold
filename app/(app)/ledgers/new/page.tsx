import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { LedgerForm } from "@/components/LedgerForm";
import { PageHeader } from "@/components/PageHeader";
import { TextLink } from "@/components/TextLink";
import { PAGE } from "./styles";

export const metadata: Metadata = { title: "Nuevo libro" };

export default async function NewLedgerPage() {
  await auth.protect();
  return (
    <div className={PAGE}>
      <PageHeader title="Nuevo libro" description="Un libro es una contabilidad aparte, con sus propias cuentas, tipos de cambio y operaciones." actions={<TextLink href="/templates">Plantilla de Excel</TextLink>} />
      <LedgerForm />
    </div>
  );
}
