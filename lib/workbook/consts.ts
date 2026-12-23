// The server's own limits, repeated because its modules cannot enter the browser. client.test.ts keeps them equal.
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_UPLOAD_OPERATIONS = 5_000;

export const WORKBOOK_EXTENSION = ".xlsx";
