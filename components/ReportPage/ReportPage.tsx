"use client";

import { PageHeader } from "@/components/PageHeader";
import { ReportToolbar } from "@/components/ReportToolbar";
import { PAGE } from "./styles";
import type { ReportPageProps } from "./types";

/** The frame of every report: what it is, what to report on, and the report. */
export function ReportPage({ title, description, toolbar, children }: ReportPageProps) {
  return (
    <div className={PAGE}>
      <PageHeader title={title} description={description} />
      <ReportToolbar {...toolbar} />
      {children}
    </div>
  );
}
