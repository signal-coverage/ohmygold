import { WorkbookError } from "@/server/application/workbook/errors";

/** Sheet name used in issues about the file as a whole. */
export const WHOLE_FILE = "File";

/** Refuses the file before any sheet has been read. */
export function refuse(message: string): never {
  throw new WorkbookError([{ sheet: WHOLE_FILE, message }]);
}

export const DAMAGED = "the file is damaged or is not an Excel workbook";
