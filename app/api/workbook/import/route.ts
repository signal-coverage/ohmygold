import { workbookHandlers } from "../handlers";

// Replaying a file takes over 30 ms per operation. The host reads this number at build time, so it must be a literal.
export const maxDuration = 300;

export const POST = workbookHandlers.importWorkbook;
