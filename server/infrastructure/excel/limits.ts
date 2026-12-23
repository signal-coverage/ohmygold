// What the adapter accepts. The writer keeps to the same limits, so it never produces a file the reader refuses.

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_SHEETS = 10;
/** Data rows, the header not counted. */
export const MAX_ROWS_PER_SHEET = 20_000;
/** Last row number Excel itself allows. */
export const MAX_ROW_NUMBER = 1_048_576;
/** The widest sheet of the format has 13 columns; this leaves room for a person's notes to be reported politely. */
export const MAX_COLUMNS = 100;
/** Excel's own limit for the text of one cell. */
export const MAX_CELL_CHARS = 32_767;

/** Files inside the archive. A real workbook has about 20. */
export const MAX_ZIP_ENTRIES = 200;
/** Total size of the archive's content once decompressed, enforced while inflating and not only by the declared sizes. */
export const MAX_INFLATED_BYTES = 64 * 1024 * 1024;
/** Text of all the cells together. A shared string is stored once but counts for every cell that uses it. */
export const MAX_TEXT_CHARS = 64 * 1024 * 1024;
/** Cells in the whole workbook: each one becomes objects in memory many times the size of its text. */
export const MAX_CELLS = 500_000;
