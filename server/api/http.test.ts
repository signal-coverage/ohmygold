import { describe, expect, it } from "vitest";
import { createTrpcHandler } from "@/server/api/http";
import { testWorld } from "@/server/application/testing/deps";

const deps = testWorld().deps;

function call(handler: (req: Request) => Promise<Response>, procedure: string, init?: RequestInit): Promise<Response> {
  return handler(new Request(`http://localhost/api/trpc/${procedure}`, init));
}

describe("tRPC HTTP handler", () => {
  it("answers 401 when no user is signed in", async () => {
    const handler = createTrpcHandler({ resolveUserId: async () => null, deps });
    const res = await call(handler, "ledger.list");
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.data.code).toBe("UNAUTHORIZED");
  });

  it("reaches the router for a signed-in user", async () => {
    const handler = createTrpcHandler({ resolveUserId: async () => "user_1", deps });
    const res = await call(handler, "ledger.list");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.data).toEqual([]);
  });

  it("resolves the user once per request, from the request itself", async () => {
    const seen: string[] = [];
    const handler = createTrpcHandler({
      resolveUserId: async (req) => {
        seen.push(new URL(req.url).pathname);
        return "user_1";
      },
      deps,
    });
    await call(handler, "ledger.systemCurrencies");
    expect(seen).toEqual(["/api/trpc/ledger.systemCurrencies"]);
  });

  it("rejects a verb tRPC does not serve", async () => {
    const handler = createTrpcHandler({ resolveUserId: async () => "user_1", deps });
    const res = await call(handler, "ledger.list", { method: "DELETE" });
    // tRPC answers 415 (it only speaks GET and POST); what matters is that no procedure runs.
    expect(res.status).toBe(415);
  });

  it("does not leak an unexpected failure while resolving the user", async () => {
    const handler = createTrpcHandler({
      resolveUserId: async () => {
        throw new Error("clerk secret=sk_live_x");
      },
      deps,
    });
    const res = await call(handler, "ledger.list");
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("sk_live_x");
  });
});
