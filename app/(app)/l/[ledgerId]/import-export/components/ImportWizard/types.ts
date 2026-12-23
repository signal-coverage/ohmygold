import type { WorkbookIssue, WorkbookPreview } from "@/lib/workbook/types";

/** What the first step asks for. */
export interface Draft {
  file: File | null;
  name: string;
  isReplacing: boolean;
}

/** A draft with nothing missing. */
export interface Upload extends Draft {
  file: File;
}

export type Outcome = "imported" | "replaced" | "not-replaced";

export type Stage =
  | { name: "choosing" }
  | { name: "refused"; issues: readonly WorkbookIssue[] }
  /** `target` is the ledger to replace as the preview saw it, only when that was asked for. */
  | { name: "checked"; upload: Upload; preview: WorkbookPreview; target: WorkbookPreview["target"]; isImporting: boolean }
  | { name: "done"; outcome: Outcome; ledgerId: string };

export interface ImportWizardState {
  stage: Stage;
  /** What the first step starts from: what was chosen last, until it has been imported. */
  draft: Draft;
  check: (upload: Upload) => Promise<void>;
  runImport: () => Promise<void>;
  back: () => void;
}
