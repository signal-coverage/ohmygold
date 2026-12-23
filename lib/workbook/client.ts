import { wallClock } from "@/lib/format";
import { WALL_CLOCK_HEADER } from "@/server/api/wall-clock";
import type { ImportRequest, PreviewRequest, WorkbookFailure, WorkbookImportResult, WorkbookIssue, WorkbookPreview } from "./types";

// Files do not travel over tRPC: these are plain requests to app/api/workbook.

const TOO_LARGE = "El archivo es más grande de lo que acepta el servidor.";
const TIMED_OUT = "El servidor no terminó a tiempo. Inténtelo de nuevo en unos minutos.";
const UNKNOWN = "Algo salió mal. Inténtelo de nuevo.";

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
  const response = await accepted(await fetch(path, { headers: ownClock() }));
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
  const response = await accepted(await fetch(path, { method: "POST", body, headers: ownClock() }));
  return (await response.json()) as Result;
}

/** The books have no timezone: the server takes "now" from this computer (see server/api/wall-clock.ts). */
const ownClock = () => ({ [WALL_CLOCK_HEADER]: wallClock() });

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
