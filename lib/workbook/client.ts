import type { ImportRequest, PreviewRequest, WorkbookFailure, WorkbookImportResult, WorkbookIssue, WorkbookPreview } from "./types";

// Files do not travel over tRPC: these are plain requests to app/api/workbook.

const TOO_LARGE = "The file is larger than the server accepts.";
const TIMED_OUT = "The server did not finish in time. Try again in a few minutes.";
const UNKNOWN = "Something went wrong. Try again.";

/** A request the server refused. `data` has the shape of a tRPC error's, so `submitErrorMessage` explains both. */
export class WorkbookRequestError extends Error {
  constructor(
    message: string,
    readonly data: { code?: string; appCode?: string },
    /** What is wrong with the file, when that is the reason. */
    readonly issues: readonly WorkbookIssue[] = [],
  ) {
    super(message);
    this.name = "WorkbookRequestError";
  }
}

export async function downloadWorkbook(path: string): Promise<{ blob: Blob; filename: string }> {
  const response = await accepted(await fetch(path));
  const filename = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "ohmygold.xlsx";
  return { blob: await response.blob(), filename };
}

export function previewWorkbook({ file, name, replaceLedgerId }: PreviewRequest): Promise<WorkbookPreview> {
  return send("/api/workbook/preview", { file, name, replaceLedgerId });
}

export function importWorkbook({ file, name, ledgerId, replace }: ImportRequest): Promise<WorkbookImportResult> {
  return send("/api/workbook/import", {
    file,
    name,
    ledgerId,
    ...(replace && { replaceLedgerId: replace.ledgerId, expectedLastSeq: replace.expectedLastSeq, confirm: "true" }),
  });
}

async function send<Result>(path: string, fields: Record<string, string | File | undefined>): Promise<Result> {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) if (value !== undefined) body.append(name, value);
  const response = await accepted(await fetch(path, { method: "POST", body }));
  return (await response.json()) as Result;
}

async function accepted(response: Response): Promise<Response> {
  if (response.ok) return response;
  const failure = await response.json().then(
    (body: Partial<WorkbookFailure> | null) => body?.error,
    () => undefined,
  );
  if (failure) throw new WorkbookRequestError(failure.message, { code: failure.code, appCode: failure.appCode }, failure.issues);
  // The host answers these itself, in its own words, when the request never reached the app or ran out of time.
  const message = response.status === 413 ? TOO_LARGE : [502, 503, 504].includes(response.status) ? TIMED_OUT : UNKNOWN;
  throw new WorkbookRequestError(message, {});
}
