import type { ReactNode } from "react";
import type { ReportToolbarProps } from "@/components/ReportToolbar";

export interface ReportPageProps {
  title: string;
  description: string;
  /** What `useReportOptions` returned. */
  toolbar: ReportToolbarProps;
  children: ReactNode;
}
