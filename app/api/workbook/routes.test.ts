import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => vi.fn());
const connection = vi.hoisted(() => vi.fn());
vi.mock("@clerk/nextjs/server", () => ({ auth }));
vi.mock("next/server", () => ({ connection }));

import * as exportRoute from "./export/route";
import * as importRoute from "./import/route";
import * as previewRoute from "./preview/route";
import * as templateRoute from "./template/route";

const URL = "http://localhost/api/workbook/x";
const ROUTES: [string, () => Promise<Response>][] = [
  ["template", () => templateRoute.GET(new Request(URL))],
  ["export", () => exportRoute.GET(new Request(URL))],
  ["preview", () => previewRoute.POST(new Request(URL, { method: "POST" }))],
  ["import", () => importRoute.POST(new Request(URL, { method: "POST" }))],
];

beforeEach(() => {
  auth.mockReset();
  connection.mockReset();
});

describe("the workbook routes", () => {
  it.each(ROUTES)("%s asks Clerk who is calling and answers 401 to nobody", async (_name, call) => {
    auth.mockResolvedValue({ userId: null });
    expect((await call()).status).toBe(401);
    expect(auth).toHaveBeenCalledOnce();
  });

  it("serves the template to any signed-in user, without a database", async () => {
    auth.mockResolvedValue({ userId: "user_1" });
    const res = await templateRoute.GET(new Request(URL));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain("attachment");
  });

  it("leaves the downloads out of the build's prerendering, where nobody is signed in", async () => {
    connection.mockRejectedValue(new Error("prerender stops here"));
    for (const { GET } of [templateRoute, exportRoute]) await expect(GET(new Request(URL))).rejects.toThrow("prerender stops here");
    expect(auth).not.toHaveBeenCalled();
  });

  it("gives an import and its preview the time a large file takes", () => {
    expect([previewRoute.maxDuration, importRoute.maxDuration]).toEqual([300, 300]);
  });
});
