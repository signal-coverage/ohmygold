import type { WorkbookIssue } from "@/server/application/workbook/errors";
import { columnLabel, sheetLabel } from "@/server/application/workbook/schema";

/** An issue located by the code's sheet and column ids, under the names the file shows. */
export function shownIssue(issue: WorkbookIssue): WorkbookIssue {
  return { ...issue, sheet: sheetLabel(issue.sheet), ...(issue.column !== undefined && { column: columnLabel(issue.column) }) };
}

/** A broken file can have one problem per cell; past this many the rest is summarised in one line. */
export const MAX_ISSUES = 200;

class TooManyIssues extends Error {}

/** Where checks report what they find. Adding one too many ends the whole check: see `collectIssues`. */
export class Issues {
  readonly list: WorkbookIssue[] = [];

  /** A problem located by the code's sheet and column ids. */
  add(issue: WorkbookIssue): void {
    this.addAsWritten(shownIssue(issue));
  }

  /** A problem with a sheet or column the format does not have: it goes by the name the file gives it. */
  addAsWritten(issue: WorkbookIssue): void {
    if (this.list.length === MAX_ISSUES) {
      this.list.push({ sheet: issue.sheet, message: "hay más problemas que no se muestran aquí" });
      throw new TooManyIssues();
    }
    this.list.push(issue);
  }
}

/** Runs `check` until it ends or has reported too much. The value only means something when there are no issues. */
export function collectIssues<T>(check: (issues: Issues) => T): { value: T | undefined; issues: WorkbookIssue[] } {
  const issues = new Issues();
  let value: T | undefined;
  try {
    value = check(issues);
  } catch (error) {
    if (!(error instanceof TooManyIssues)) throw error;
  }
  return { value, issues: issues.list };
}
