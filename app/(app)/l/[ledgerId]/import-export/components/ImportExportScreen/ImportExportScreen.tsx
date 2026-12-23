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
      <PageHeader title="Import and export" description="Take a ledger out as an Excel workbook, or turn a workbook into a ledger." />
      <CopyNotice />
      <ExportCard />
      <ImportWizard />
      <TemplateCard />
      <ImportHistory />
    </div>
  );
}
