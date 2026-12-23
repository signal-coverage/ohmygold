"use client";

import { CopyNotice } from "@/components/CopyNotice";
import { PageHeader } from "@/components/PageHeader";
import { TemplateCard } from "@/components/TemplateCard";
import { ExportCard } from "../ExportCard";
import { ImportHistory } from "../ImportHistory";
import { ImportWizard } from "../ImportWizard";
import { SCREEN } from "./styles";

export function ImportExportScreen() {
  return (
    <div className={SCREEN}>
      <PageHeader title="Importar y exportar" description="Exporte un libro a un archivo de Excel o convierta un archivo de Excel en un libro." />
      <CopyNotice />
      <ExportCard />
      <ImportWizard />
      <TemplateCard />
      <ImportHistory />
    </div>
  );
}
