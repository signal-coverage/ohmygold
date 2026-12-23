import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { CopyNotice } from "@/components/CopyNotice";
import { PageHeader } from "@/components/PageHeader";
import { TemplateCard } from "@/components/TemplateCard";
import { TextLink } from "@/components/TextLink";
import { PAGE } from "./styles";

export const metadata: Metadata = { title: "Plantillas" };

export default async function TemplatesPage() {
  await auth.protect();
  return (
    <div className={PAGE}>
      <PageHeader
        title="Plantillas"
        description="Archivos para completar. Para importar uno, abra cualquier libro y vaya a Importar y exportar."
        actions={<TextLink href="/">Abrir un libro</TextLink>}
      />
      <CopyNotice />
      <TemplateCard />
    </div>
  );
}
