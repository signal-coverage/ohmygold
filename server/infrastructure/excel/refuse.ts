import { WorkbookError } from "@/server/application/workbook/errors";

/** Sheet name used in issues about the file as a whole. */
export const WHOLE_FILE = "Archivo";

/** Refuses the file before any sheet has been read. */
export function refuse(message: string): never {
  throw new WorkbookError([{ sheet: WHOLE_FILE, message }]);
}

export const TOO_MUCH_TEXT = "el archivo es demasiado grande: sus celdas tienen demasiado texto";
export const DAMAGED = "el archivo está dañado o no es de Excel";
