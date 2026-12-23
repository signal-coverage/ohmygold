import type { WorkbookImportResult, WorkbookIssue } from "@/lib/workbook/types";
import { WorkbookRequestError } from "@/lib/workbook/client";
import type { Outcome } from "./types";

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

export function outcomeOf(result: WorkbookImportResult): Outcome {
  if (!("replaced" in result)) return "imported";
  return result.replaced ? "replaced" : "not-replaced";
}

/** What is wrong with the file, or undefined when the request failed for any other reason. */
export function issuesOf(error: unknown): readonly WorkbookIssue[] | undefined {
  return error instanceof WorkbookRequestError && error.issues.length > 0 ? error.issues : undefined;
}
