import { createHash, randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { getWorkbookFiles } from "@/server/api/composition";
import { ImportSlots, MAX_RUNNING_IMPORTS } from "@/server/api/import-slots";
import { createWorkbookHandlers, MAX_OPERATIONS } from "@/server/api/workbook-http";
import { StoreInvariantError } from "@/server/application/errors";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupRichLedger } from "@/server/application/testing/rich-ledger";
import { listImports } from "@/server/application/use-cases/list-imports";
import { listLedgers } from "@/server/application/use-cases/list-ledgers";
import type { WorkbookData } from "@/server/application/workbook/model";

const files = getWorkbookFiles();
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const NAME = "books.xlsx";

type Fields = Record<string, string | Blob | undefined>;

async function setup(userId: string | null = OWNER.userId) {
  const rich = await setupRichLedger();
  const { deps } = rich.world;
  const bytes = await files.write(rich.data);
  const handlers = createWorkbookHandlers({ resolveUserId: async () => userId, deps });
  const good = (): Fields => ({ file: new File([bytes as BlobPart], NAME), name: "Copy", ledgerId: randomUUID() });
  const ledgers = async () => (await listLedgers(deps, { actor: OWNER })).map(({ name, status }) => `${name} ${status}`).sort();
  return { ...rich, deps, bytes, handlers, good, ledgers };
}

function post(fields: Fields, headers: HeadersInit = {}): Request {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) form.append(key, value);
  return new Request("http://localhost/api/workbook/import", { method: "POST", body: form, headers });
}
const get = (query = "") => new Request(`http://localhost/api/workbook/export${query}`);

/** A body that never ends and remembers how much of it was taken. */
function endless() {
  const taken = { bytes: 0, cancelled: false };
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      taken.bytes += 256 * 1024;
      controller.enqueue(new Uint8Array(256 * 1024));
    },
    cancel() {
      taken.cancelled = true;
    },
  }, { highWaterMark: 0 });
  const request = (headers: HeadersInit) =>
    new Request("http://localhost/api/workbook/import", { method: "POST", body, duplex: "half", headers: { "content-type": "multipart/form-data; boundary=x", ...headers } } as RequestInit);
  return { taken, request };
}

describe("who may call", () => {
  it("answers 401 to every route when nobody is signed in, before reading the body", async () => {
    const { handlers } = await setup(null);
    for (const res of [await handlers.template(get()), await handlers.exportLedger(get(`?ledgerId=${randomUUID()}`))]) {
      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({ error: { code: "UNAUTHORIZED", message: "Inicie sesión para continuar." } });
    }
    for (const handler of [handlers.preview, handlers.importWorkbook]) {
      const { taken, request } = endless();
      const req = request({});
      expect((await handler(req)).status).toBe(401);
      expect(taken.bytes).toBe(0);
    }
  });

  it("answers 403 to somebody who is not a member, for an export and for a ledger to replace", async () => {
    const { ledgerId, deps, good } = await setup();
    const handlers = createWorkbookHandlers({ resolveUserId: async () => "stranger", deps });
    expect((await handlers.exportLedger(get(`?ledgerId=${ledgerId}`))).status).toBe(403);
    expect((await handlers.preview(post({ ...good(), replaceLedgerId: ledgerId }))).status).toBe(403);
    expect((await handlers.importWorkbook(post({ ...good(), replaceLedgerId: ledgerId, expectedLastSeq: "1", confirm: "true" }))).status).toBe(403);
    expect(await listLedgers(deps, { actor: { userId: "stranger" } })).toEqual([]);
  });

  it("refuses an upload that another site makes the browser send", async () => {
    const { handlers, good, ledgers } = await setup();
    for (const site of ["cross-site", "same-site"]) expect((await handlers.importWorkbook(post(good(), { "sec-fetch-site": site }))).status).toBe(403);
    expect(await ledgers()).toHaveLength(1);
    expect((await handlers.importWorkbook(post(good(), { "sec-fetch-site": "same-origin" }))).status).toBe(200);
  });

  it("does not leak why the user could not be resolved, nor what the store says", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps } = await setup();
    const noUser = createWorkbookHandlers({
      resolveUserId: async () => {
        throw new Error("clerk secret=sk_live_x");
      },
      deps,
    });
    const broken = createWorkbookHandlers({
      resolveUserId: async () => OWNER.userId,
      deps: { ...deps, uow: { ...deps.uow, run: () => Promise.reject(new StoreInvariantError("relation ledger is broken")) } },
    });
    for (const res of [await noUser.template(get()), await broken.exportLedger(get(`?ledgerId=${randomUUID()}`))]) {
      expect(res.status).toBe(500);
      expect(await res.text()).not.toMatch(/sk_live_x|relation/);
    }
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });
});

describe("downloads", () => {
  it("serves the template as an attachment nobody caches", async () => {
    const { handlers } = await setup();
    const res = await handlers.template(get());
    expect(res.status).toBe(200);
    expect(Object.fromEntries(res.headers)).toMatchObject({
      "content-type": XLSX,
      "content-disposition": 'attachment; filename="ohmygold-template.xlsx"',
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    // Its example rows are refused by the reader: that is how it is recognised here.
    await expect(files.read(new Uint8Array(await res.arrayBuffer()), NAME)).rejects.toThrow(/fila de ejemplo/);
  });

  it("exports the ledger, to a viewer too", async () => {
    const { ledgerId, deps, data, run } = await setup();
    await run("write", (tx) => tx.members.add("viewer", "VIEWER"));
    const handlers = createWorkbookHandlers({ resolveUserId: async () => "viewer", deps });
    const res = await handlers.exportLedger(get(`?ledgerId=${ledgerId}`));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="ohmygold-[a-z0-9-]+\.xlsx"$/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const read = await files.read(new Uint8Array(await res.arrayBuffer()), NAME);
    expect(read.operations).toHaveLength(data.operations.length);
    expect(read.journal).toEqual(data.journal);
  });

  it("answers 400 without a valid ledger id", async () => {
    const { handlers } = await setup();
    for (const query of ["", "?ledgerId=x"]) expect((await handlers.exportLedger(get(query))).status).toBe(400);
  });
});

describe("the size of an upload", () => {
  it("answers 413 from the declared length, without reading any of it", async () => {
    const { handlers } = await setup();
    for (const handler of [handlers.preview, handlers.importWorkbook]) {
      const { taken, request } = endless();
      const req = request({ "content-length": String(6 * 1024 * 1024) });
      const res = await handler(req);
      expect(res.status).toBe(413);
      expect((await res.json()).error.message).toContain("5 MiB");
      expect(taken.bytes).toBe(0);
    }
  });

  it.each<Record<string, string>>([{}, { "content-length": "10" }, { "content-length": "lots" }])("stops reading past the limit whatever the headers say: %j", async (headers) => {
    const { handlers } = await setup();
    const { taken, request } = endless();
    expect((await handlers.importWorkbook(request(headers))).status).toBe(413);
    expect(taken.cancelled).toBe(true);
    expect(taken.bytes).toBeLessThan(6 * 1024 * 1024);
  });

  it("answers 413 for a file just over the limit inside a body within it, and never opens it", async () => {
    const { deps, good } = await setup();
    const read = vi.fn(files.read);
    const handlers = createWorkbookHandlers({ resolveUserId: async () => OWNER.userId, deps, files: { ...files, read } });
    const file = new File([new Uint8Array(files.maxFileBytes + 1)], NAME);
    expect((await handlers.preview(post({ ...good(), file }))).status).toBe(413);
    expect(read).not.toHaveBeenCalled();
  });
});

describe("a request that makes no sense", () => {
  it("answers 400 when it is not a form, or lacks a part of it", async () => {
    const { handlers, good, ledgerId, ledgers } = await setup();
    const json = new Request("http://localhost/x", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
    const torn = new Request("http://localhost/x", { method: "POST", body: "--x\r\nnope", headers: { "content-type": "multipart/form-data; boundary=x" } });
    const bad = [
      json,
      torn,
      new Request("http://localhost/x", { method: "POST" }),
      post({ ...good(), file: undefined }),
      post({ ...good(), file: "text" }),
      post({ ...good(), name: " " }),
      post({ ...good(), ledgerId: undefined }),
      post({ ...good(), ledgerId: "x" }),
      // Replacing is never half asked for: neither a missing part nor a leftover one becomes a plain import.
      post({ ...good(), replaceLedgerId: ledgerId, confirm: "true" }),
      post({ ...good(), replaceLedgerId: ledgerId, expectedLastSeq: "1" }),
      post({ ...good(), confirm: "true" }),
      post({ ...good(), expectedLastSeq: "1" }),
    ];
    for (const [i, req] of bad.entries()) expect((await handlers.importWorkbook(req)).status, `request ${i}`).toBe(400);
    expect(await ledgers()).toHaveLength(1);
  });

  it("answers 422 with the place of every problem in the file", async () => {
    const { handlers, good, data, ledgers } = await setup();
    const tampered: WorkbookData = { ...data, journal: data.journal.map((row, i) => (i === 0 ? { ...row, native: "1" } : row)) };
    const file = new File([(await files.write(tampered)) as BlobPart], NAME);
    const res = await handlers.importWorkbook(post({ ...good(), file }));
    expect(res.status).toBe(422);
    const { error } = await res.json();
    expect(error).toMatchObject({ code: "UNPROCESSABLE_CONTENT", appCode: "WORKBOOK_INVALID" });
    expect(error.issues[0]).toMatchObject({ sheet: "Control", row: 2, column: "Saldo en su moneda" });

    const renamed = await handlers.preview(post({ ...good(), file: new File(["a,b"], NAME) }));
    expect(renamed.status).toBe(422);
    expect((await renamed.json()).error.issues).toEqual([{ sheet: "Archivo", message: expect.stringContaining("no es de Excel") }]);
    expect(await ledgers()).toHaveLength(1);
  });

  it("answers 422 to more operations than one request has time for, before replaying any", async () => {
    const { deps, data, good } = await setup();
    const many = await files.write({ ...data, operations: Array.from({ length: MAX_OPERATIONS + 1 }, () => data.operations[0]!) });
    const run = vi.spyOn(deps.uow, "run");
    const handlers = createWorkbookHandlers({ resolveUserId: async () => OWNER.userId, deps });
    for (const handler of [handlers.preview, handlers.importWorkbook]) {
      const res = await handler(post({ ...good(), file: new File([many as BlobPart], NAME) }));
      expect(res.status).toBe(422);
      expect((await res.json()).error.issues).toEqual([{ sheet: "Operaciones", message: "el archivo tiene 5001 operaciones; se pueden importar como máximo 5000 a la vez" }]);
    }
    expect(run).not.toHaveBeenCalled();
  });
});

describe("requests at the same time", () => {
  /** Handlers that share one set of slots, for any user, whose file reading waits until the test lets it go on. */
  async function slow() {
    const { deps, good } = await setup();
    const waiting: { resolve: () => void; reject: (error: Error) => void }[] = [];
    const read: typeof files.read = async (...args) => {
      await new Promise<void>((resolve, reject) => waiting.push({ resolve, reject }));
      return files.read(...args);
    };
    const slots = new ImportSlots();
    const as = (userId: string, reader = read) => createWorkbookHandlers({ resolveUserId: async () => userId, deps, files: { ...files, read: reader }, slots });
    const running = (count: number) => vi.waitFor(() => expect(waiting).toHaveLength(count));
    return { as, good, waiting, running };
  }
  async function expectBusy(res: Response, message: RegExp) {
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await res.json()).error).toEqual({ code: "TOO_MANY_REQUESTS", message: expect.stringMatching(message) });
  }

  it("runs one preview or import per user, and the next once it has ended", async () => {
    const { as, good, waiting, running } = await slow();
    const first = as("ana").preview(post(good()));
    await running(1);
    await expectBusy(await as("ana").preview(post(good())), /suya en curso/);
    await expectBusy(await as("ana").importWorkbook(post(good())), /suya en curso/);
    expect(waiting).toHaveLength(1);
    waiting[0]!.resolve();
    expect((await first).status).toBe(200);
    expect((await as("ana", files.read).importWorkbook(post(good()))).status).toBe(200);
  });

  it("lets the user try again after a failure", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { as, good, waiting, running } = await slow();
    const first = as("ana").importWorkbook(post(good()));
    await running(1);
    waiting[0]!.reject(new Error("broken"));
    expect((await first).status).toBe(500);
    expect((await as("ana", files.read).preview(post(good()))).status).toBe(200);
    log.mockRestore();
  });

  it("runs a few at a time for everybody", async () => {
    const { as, good, waiting, running } = await slow();
    const busy = Array.from({ length: MAX_RUNNING_IMPORTS }, (_, i) => as(`user${i}`).preview(post(good())));
    await running(MAX_RUNNING_IMPORTS);
    await expectBusy(await as("ana").preview(post(good())), /ocupado/);
    expect((await as("ana").template(get())).status).toBe(200);
    waiting[0]!.resolve();
    await busy[0];
    expect((await as("ana", files.read).preview(post(good()))).status).toBe(200);
    for (const { resolve } of waiting) resolve();
    expect((await Promise.all(busy)).map((res) => res.status)).toEqual(busy.map(() => 200));
  });

  it("does not count an upload that is still arriving", async () => {
    const { as, good } = await slow();
    const stalled = new ReadableStream<Uint8Array>({ pull: () => new Promise(() => {}) });
    void as("ana").preview(new Request("http://localhost/x", { method: "POST", body: stalled, duplex: "half", headers: { "content-type": "multipart/form-data; boundary=x" } } as RequestInit));
    expect((await as("ana", files.read).preview(post(good()))).status).toBe(200);
  });
});

describe("a good file", () => {
  it("previews what an import would do, naming accounts and the currency, and stores nothing", async () => {
    const { handlers, good, data, ledgerId, ledgers } = await setup();
    const res = await handlers.preview(post({ ...good(), replaceLedgerId: ledgerId }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const preview = await res.json();
    expect(preview).toMatchObject({ ok: true, issues: [], warnings: [], functionalCurrency: "ARS", summary: { entries: data.operations.length }, target: { ledgerId, lastSeq: String(data.operations.length) } });
    const cash = data.accounts.find((a) => a.name === "Cash ARS")!;
    const journal = data.journal.find((row) => row.accountKey === cash.key)!;
    expect(preview.balances).toContainEqual({ accountKey: cash.key, accountName: "Cash ARS", currency: "ARS", native: journal.native, functional: journal.functional });
    expect(await ledgers()).toHaveLength(1);
  });

  it("names a balance after its account, whatever keys the categories have", async () => {
    const { handlers, good, data } = await setup();
    const cash = data.accounts.find((a) => a.name === "Cash ARS")!;
    const first = data.categories[0]!;
    // The Category column names categories by their own list, so a category may have the key of an account.
    const file: WorkbookData = {
      ...data,
      categories: data.categories.map((c) => (c === first ? { ...c, key: cash.key } : c)),
      operations: data.operations.map((o) => (o.category === first.key ? { ...o, category: cash.key } : o)),
    };
    const preview = await (await handlers.preview(post({ ...good(), file: new File([await files.write(file) as BlobPart], "ledger.xlsx") }))).json();
    expect(preview).toMatchObject({ ok: true, issues: [] });
    expect(preview.balances).toContainEqual(expect.objectContaining({ accountKey: cash.key, accountName: "Cash ARS" }));
  });

  it("imports it under the hash of its bytes, and replays the same request", async () => {
    const { handlers, good, bytes, deps, ledgers } = await setup();
    const fields = good();
    const first = await handlers.importWorkbook(post(fields));
    expect(first.status).toBe(200);
    const { ledgerId } = await first.json();
    expect(ledgerId).toBe(fields.ledgerId);
    const again = await handlers.importWorkbook(post(fields));
    expect(await again.json()).toEqual({ ledgerId, replayed: true });
    expect(await ledgers()).toHaveLength(2);
    expect(await listImports(deps, { ledgerId, actor: OWNER })).toMatchObject([{ fileHash: createHash("sha256").update(bytes).digest("hex") }]);

    const read = await files.read(bytes, NAME);
    const other = new File([(await files.write({ ...read, meta: { ...read.meta, exportCode: "another" } })) as BlobPart], NAME);
    expect((await handlers.importWorkbook(post({ ...fields, file: other }))).status).toBe(409);
    expect(await ledgers()).toHaveLength(2);
  });

  it("replaces the ledger the preview saw, once", async () => {
    const { handlers, good, ledgerId, data, ledgers } = await setup();
    const fields: Fields = { ...good(), replaceLedgerId: ledgerId, expectedLastSeq: String(data.operations.length), confirm: "true" };
    for (let i = 0; i < 2; i++) {
      const res = await handlers.importWorkbook(post(fields));
      expect(await res.json()).toEqual({ ledgerId: fields.ledgerId, archivedLedgerId: ledgerId, replaced: true });
    }
    expect((await ledgers()).map((l) => l.split(" ").at(-1)).sort()).toEqual(["ACTIVE", "ARCHIVED"]);
  });

  it("archives nothing when the ledger moved since the preview", async () => {
    const { handlers, good, ledgerId, ledgers } = await setup();
    const fields: Fields = { ...good(), replaceLedgerId: ledgerId, expectedLastSeq: "1", confirm: "true" };
    const res = await handlers.importWorkbook(post(fields));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ledgerId: fields.ledgerId, replaced: false });
    expect((await ledgers()).every((l) => l.endsWith("ACTIVE"))).toBe(true);
  });
});
