import type { WorkbookIssue } from "@/server/application/workbook/errors";

/** A broken file can have one problem per cell; past this many the rest is summarised in one line. */
export const MAX_ISSUES = 200;

class TooManyIssues extends Error {}

/** Where checks report what they find. Adding one too many ends the whole check: see `collectIssues`. */
export class Issues {
  readonly list: WorkbookIssue[] = [];

  add(issue: WorkbookIssue): void {
    if (this.list.length === MAX_ISSUES) {
      this.list.push({ sheet: issue.sheet, message: "there are more problems, not listed here" });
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
