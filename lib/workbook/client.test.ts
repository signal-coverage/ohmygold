import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_OPERATIONS } from "@/server/api/workbook-http";
import { MAX_FILE_BYTES } from "@/server/infrastructure/excel/limits";
import { downloadWorkbook, importWorkbook, previewWorkbook, WorkbookRequestError } from "./client";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_OPERATIONS } from "./consts";

afterEach(() => vi.unstubAllGlobals());

function answer(body: BodyInit | object, init?: ResponseInit) {
  const isPlain = typeof body === "object" && !(body instanceof Blob);
  const fetched = vi.fn<typeof fetch>(async () => (isPlain ? Response.json(body, init) : new Response(body as BodyInit, init)));
  vi.stubGlobal("fetch", fetched);
  return { fetched, sent: () => Object.fromEntries(fetched.mock.calls[0]![1]!.body as FormData) };
}
const file = new File(["x"], "books.xlsx");

describe("the workbook client", () => {
  it("states the limits the server enforces", () => {
    expect([MAX_UPLOAD_BYTES, MAX_UPLOAD_OPERATIONS]).toEqual([MAX_FILE_BYTES, MAX_OPERATIONS]);
  });

  it("previews with the ledger to replace only when there is one", async () => {
    const first = answer({ ok: true });
    await previewWorkbook({ file, name: "Copy" });
    expect(first.fetched.mock.calls[0]![0]).toBe("/api/workbook/preview");
    expect(first.sent()).toEqual({ file: expect.any(File), name: "Copy" });
    const second = answer({ ok: true });
    await previewWorkbook({ file, name: "Copy", replaceLedgerId: "old" });
    expect(second.sent()).toEqual({ file: expect.any(File), name: "Copy", replaceLedgerId: "old" });
  });

  it("imports with everything a replacement needs", async () => {
    const { fetched, sent } = answer({ ledgerId: "new", replaced: true });
    expect(await importWorkbook({ file, name: "Copy", ledgerId: "new", replace: { ledgerId: "old", expectedLastSeq: "7" } })).toEqual({ ledgerId: "new", replaced: true });
    expect(fetched.mock.calls[0]![0]).toBe("/api/workbook/import");
    expect(sent()).toEqual({ file: expect.any(File), name: "Copy", ledgerId: "new", replaceLedgerId: "old", expectedLastSeq: "7", confirm: "true" });
  });

  it("keeps the code and the problems of a rejection", async () => {
    const issues = [{ sheet: "Meta", message: "wrong" }];
    answer({ error: { code: "UNPROCESSABLE_CONTENT", appCode: "WORKBOOK_INVALID", message: "Meta: wrong", issues } }, { status: 422 });
    const error = await previewWorkbook({ file, name: "Copy" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WorkbookRequestError);
    expect(error).toMatchObject({ message: "Meta: wrong", data: { code: "UNPROCESSABLE_CONTENT", appCode: "WORKBOOK_INVALID" }, issues });
  });

  it.each([
    [413, /más grande de lo que acepta/],
    [504, /no terminó a tiempo/],
    [502, /no terminó a tiempo/],
    [500, /Algo salió mal/],
  ])("explains a %i of the host, which is not JSON", async (status, message) => {
    answer("<html>nope</html>", { status });
    await expect(importWorkbook({ file, name: "Copy", ledgerId: "new" })).rejects.toThrow(message);
  });

  it("downloads under the name the server chose", async () => {
    answer(new Blob(["bytes"]), { headers: { "content-disposition": 'attachment; filename="ohmygold-home.xlsx"' } });
    const { blob, filename } = await downloadWorkbook("/api/workbook/export?ledgerId=x");
    expect(filename).toBe("ohmygold-home.xlsx");
    expect(await blob.text()).toBe("bytes");
    answer({ error: { code: "FORBIDDEN", message: "no" } }, { status: 403 });
    await expect(downloadWorkbook("/x")).rejects.toThrow("no");
  });
});
