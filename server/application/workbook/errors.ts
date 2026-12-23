import { ApplicationError } from "@/server/application/errors";

/** One problem in a workbook, with as much of its place as is known. */
export interface WorkbookIssue {
  sheet: string;
  /** 1-based spreadsheet row; the header is row 1. */
  row?: number;
  /** Header name of the column, or its letter when the column has no known header. */
  column?: string;
  message: string;
}

/** Issue lists can be as long as the file; the message only previews them. */
const MESSAGE_ISSUES = 5;

function describeIssue({ sheet, row, column, message }: WorkbookIssue): string {
  const place = [`${sheet}${row === undefined ? "" : ` row ${row}`}`, ...(column === undefined ? [] : [column])].join(", ");
  return `${place}: ${message}`;
}

/** The workbook cannot be used. Lists every issue found, not just the first; `message` previews them. */
export class WorkbookError extends ApplicationError {
  constructor(readonly issues: readonly WorkbookIssue[]) {
    const rest = issues.length - MESSAGE_ISSUES;
    super("WORKBOOK_INVALID", issues.slice(0, MESSAGE_ISSUES).map(describeIssue).join("; ") + (rest > 0 ? `; and ${rest} more` : ""));
  }
}
