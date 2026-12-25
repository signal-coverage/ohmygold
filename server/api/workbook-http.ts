import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import { z } from "zod";
import { getDeps, getImportSlots, getWorkbookFiles } from "@/server/api/composition";
import { toTrpcError } from "@/server/api/errors";
import { RETRY_AFTER_SECONDS, type ImportSlots } from "@/server/api/import-slots";
import { WALL_CLOCK_HEADER, withWallClock } from "@/server/api/wall-clock";
import { ApplicationError, ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { buildTemplate } from "@/server/application/use-cases/build-template";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { exportLedger } from "@/server/application/use-cases/export-ledger";
import { importWorkbook } from "@/server/application/use-cases/import-workbook";
import { previewImport, type ImportPreview } from "@/server/application/use-cases/preview-import";
import { importAndReplace, type ImportAndReplaceResult } from "@/server/application/use-cases/replace-ledger";
import { WorkbookError, type WorkbookIssue } from "@/server/application/workbook/errors";
import type { WorkbookData } from "@/server/application/workbook/model";
import { DomainError } from "@/server/domain";

// Files travel over plain HTTP, not tRPC: a workbook is bytes in both directions.

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const TEMPLATE_NAME = "ohmygold-template.xlsx";

/** Room for the multipart boundaries and the short fields around the file. */
const FORM_OVERHEAD_BYTES = 64 * 1024;

/**
 * Operations one request may replay. An import is one transaction: the largest one took 161.8 s on the embedded database
 * (measured), a hosted one adds its latency to that, and the host stops a request at 300 s. It limits the request, not the
 * format.
 */
export const MAX_OPERATIONS = 5_000;

/** Turns a workbook into `.xlsx` bytes and back. The composition root provides it. */
export interface WorkbookFiles {
  readonly maxFileBytes: number;
  /** Refuses a file with more than `maxOperations` before interpreting any of them. */
  read(bytes: Uint8Array, filename: string, limits?: { maxOperations?: number }): Promise<WorkbookData>;
  write(data: WorkbookData, opts?: { template?: boolean }): Promise<Uint8Array>;
}

export interface WorkbookHandlerOptions {
  /** Who is calling. The transport (Clerk, in the app) answers; this layer never inspects credentials. */
  readonly resolveUserId: (req: Request) => Promise<string | null>;
  /** Tests inject in-memory dependencies; the app leaves them out and gets the composition root. */
  readonly deps?: UseCaseDeps;
  readonly files?: WorkbookFiles;
  readonly slots?: ImportSlots;
}

/** The body of a preview: what the use case reports, with what a person needs to read the balances. */
export interface WorkbookPreview extends Omit<ImportPreview, "balances"> {
  /** Currency of every `functional` amount. */
  functionalCurrency: string;
  balances: (ImportPreview["balances"][number] & { accountName: string })[];
}

/** The body of an import. `replaced` only comes back when replacing was asked for. */
export type WorkbookImportResult = { ledgerId: string; replayed: boolean } | ImportAndReplaceResult;

/** The body of every failure. */
export interface WorkbookFailure {
  error: { code: string; appCode?: string; message: string; issues?: readonly WorkbookIssue[] };
}

type Handler = (req: Request) => Promise<Response>;

export function createWorkbookHandlers(options: WorkbookHandlerOptions): Record<"template" | "exportLedger" | "preview" | "importWorkbook", Handler> {
  const files = options.files ?? getWorkbookFiles();
  const slots = options.slots ?? getImportSlots();
  // Resolved on demand: the template, a 401 and a 413 never need the database's configuration.
  const deps = (req: Request) => {
    const base = options.deps ?? getDeps();
    return { ...base, clock: withWallClock(base.clock, req.headers.get(WALL_CLOCK_HEADER)) };
  };

  const route =
    (answer: (req: Request, actor: Actor) => Promise<Response>): Handler =>
    async (req) => {
      try {
        const userId = await options.resolveUserId(req);
        if (userId === null) throw new TRPCError({ code: "UNAUTHORIZED", message: "Inicie sesión para continuar." });
        return await answer(req, { userId });
      } catch (error) {
        return failure(error);
      }
    };

  return {
    template: route(async () => attachment(await files.write(buildTemplate(), { template: true }), TEMPLATE_NAME)),

    exportLedger: route(async (req, actor) => {
      const { ledgerId } = parseInput(z.object({ ledgerId: z.uuid() }), { ledgerId: new URL(req.url).searchParams.get("ledgerId") });
      const { data, filename } = await exportLedger(deps(req), { ledgerId, actor });
      return attachment(await files.write(data), filename);
    }),

    preview: route(async (req, actor) => {
      const form = await readForm(req, files.maxFileBytes);
      const { name, replaceLedgerId } = parseInput(z.object({ name: z.string(), replaceLedgerId: z.uuid().optional() }), fieldsOf(form));
      // The slot is taken once the body has arrived: a slow upload must not keep others out.
      return slots.run(actor.userId, async () => {
        const { data, fileHash } = await readUpload(form, files);
        const preview = await previewImport(deps(req), { actor, data, fileHash, name, ...(replaceLedgerId !== undefined && { replaceLedgerId }) });
        return json(withNames(preview, data));
      });
    }),

    importWorkbook: route(async (req, actor) => {
      const form = await readForm(req, files.maxFileBytes);
      const { name, ledgerId, replaceLedgerId, expectedLastSeq, confirm } = parseInput(importFields, fieldsOf(form));
      return slots.run(actor.userId, async () => {
        const { data, fileHash } = await readUpload(form, files);
        const input = { actor, data, fileHash, name, ledgerId };
        const result: WorkbookImportResult =
          replaceLedgerId === undefined
            ? await importWorkbook(deps(req), { ...input, mode: "new" })
            : await importAndReplace(deps(req), { ...input, replace: { ledgerId: replaceLedgerId, expectedLastSeq: expectedLastSeq ?? "" }, confirm: confirm === "true" });
        return json(result);
      });
    }),
  };
}

const importFields = z
  .object({ name: z.string(), ledgerId: z.uuid(), replaceLedgerId: z.uuid().optional(), expectedLastSeq: z.string().optional(), confirm: z.string().optional() })
  // Somebody who sends these means to replace; importing next to the old ledger instead would be a surprise.
  .refine((f) => f.replaceLedgerId !== undefined || (f.expectedLastSeq === undefined && f.confirm === undefined), { message: "indique qué libro reemplazar", path: ["replaceLedgerId"] });

/** The text fields of the form; the file is read apart. */
function fieldsOf(form: FormData): Record<string, string> {
  return Object.fromEntries([...form].filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

/** Reads a multipart body without ever holding more than the largest one allowed. */
async function readForm(req: Request, maxFileBytes: number): Promise<FormData> {
  // Session cookies are SameSite=Lax already; a browser that says the request comes from elsewhere is refused anyway.
  const site = req.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") throw new TRPCError({ code: "FORBIDDEN", message: "Solo se pueden subir archivos desde la propia aplicación." });

  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("multipart/form-data")) throw new ValidationError(["la solicitud debe ser un formulario con un archivo"]);
  const body = await readBody(req, maxFileBytes);
  try {
    return await new Response(body, { headers: { "content-type": type } }).formData();
  } catch {
    throw new ValidationError(["no se pudo leer el formulario; envíelo de nuevo"]);
  }
}

/** `Content-Length` refuses an honest oversized upload at once; counting stops one that lies or does not say. */
async function readBody(req: Request, maxFileBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const limit = maxFileBytes + FORM_OVERHEAD_BYTES;
  if (Number(req.headers.get("content-length")) > limit) throw tooLarge(maxFileBytes);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw tooLarge(maxFileBytes);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function tooLarge(maxFileBytes: number): TRPCError {
  return new TRPCError({ code: "PAYLOAD_TOO_LARGE", message: `El archivo supera los ${maxFileBytes / 1024 / 1024} MiB, el máximo que se puede importar.` });
}

async function readUpload(form: FormData, files: WorkbookFiles): Promise<{ data: WorkbookData; fileHash: string }> {
  const file = form.get("file");
  if (!(file instanceof File)) throw new ValidationError(["elija un archivo para importar"]);
  if (file.size > files.maxFileBytes) throw tooLarge(files.maxFileBytes);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const data = await files.read(bytes, file.name, { maxOperations: MAX_OPERATIONS });
  return { data, fileHash: createHash("sha256").update(bytes).digest("hex") };
}

function withNames(preview: ImportPreview, data: WorkbookData): WorkbookPreview {
  const names = new Map(data.accounts.map((a) => [a.key, a.name]));
  return {
    ...preview,
    functionalCurrency: data.meta.functionalCurrency,
    balances: preview.balances.map((b) => ({ ...b, accountName: names.get(b.accountKey) ?? b.accountKey })),
  };
}

const COMMON_HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

const json = (body: WorkbookPreview | WorkbookImportResult | WorkbookFailure, status = 200, headers: Record<string, string> = {}): Response => Response.json(body, { status, headers: { ...COMMON_HEADERS, ...headers } });

/** `filename` must be plain ASCII without quotes, as the use cases make it. */
function attachment(bytes: Uint8Array, filename: string): Response {
  return new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { ...COMMON_HEADERS, "content-type": XLSX, "content-disposition": `attachment; filename="${filename}"` } });
}

/** The same mapping as tRPC, so nothing the database says gets out, plus the list of problems of a refused workbook. */
function failure(error: unknown): Response {
  const mapped = toTrpcError(error);
  const { cause } = mapped;
  const appCode = cause instanceof ApplicationError || cause instanceof DomainError ? cause.code : undefined;
  return json(
    { error: { code: mapped.code, ...(appCode !== undefined && { appCode }), message: mapped.message, ...(cause instanceof WorkbookError && { issues: cause.issues }) } },
    getHTTPStatusCodeFromError(mapped),
    mapped.code === "TOO_MANY_REQUESTS" ? { "retry-after": String(RETRY_AFTER_SECONDS) } : {},
  );
}
