import type { WorkbookPreview } from "@/server/api/workbook-http";

export type { WorkbookFailure, WorkbookImportResult, WorkbookPreview } from "@/server/api/workbook-http";
export type WorkbookIssue = WorkbookPreview["issues"][number];

export interface PreviewRequest {
  file: File;
  /** Name of the ledger to create. */
  name: string;
  replaceLedgerId?: string;
}

export interface ImportRequest {
  file: File;
  name: string;
  /** Id of the ledger to create: the same one for every retry, so the server repeats nothing. */
  ledgerId: string;
  /** The ledger to archive and the state it had in the preview. */
  replace?: { ledgerId: string; expectedLastSeq: string };
}
