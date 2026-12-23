import { describe, expect, it, vi } from "vitest";
import { createContext, createCallerFactory, protectedProcedure, publicProcedure, router } from "@/server/api/trpc";
import { LedgerNotFoundError } from "@/server/application/errors";
import { testWorld } from "@/server/application/testing/deps";
import { z } from "zod";

const testRouter = router({
  whoAmI: protectedProcedure.query(({ ctx }) => ctx.actor),
  open: publicProcedure.query(() => "ok"),
  missingLedger: protectedProcedure.query(() => {
    throw new LedgerNotFoundError("l1");
  }),
  explode: publicProcedure.query(() => {
    throw new Error("password=hunter2");
  }),
  echo: publicProcedure.input(z.object({ n: z.number() })).query(({ input }) => input.n),
});
const callerFor = createCallerFactory(testRouter);
const deps = testWorld().deps;

describe("procedures", () => {
  it("rejects a protected call without a user and lets a public call through", async () => {
    const anonymous = callerFor(createContext({ userId: null, deps }));
    await expect(anonymous.whoAmI()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(anonymous.open()).resolves.toBe("ok");
  });

  it("gives a protected procedure the actor", async () => {
    await expect(callerFor(createContext({ userId: "u1", deps })).whoAmI()).resolves.toEqual({ userId: "u1" });
  });

  it("maps application errors thrown inside a procedure", async () => {
    const caller = callerFor(createContext({ userId: "u1", deps }));
    await expect(caller.missingLedger()).rejects.toMatchObject({ code: "NOT_FOUND", message: expect.stringContaining("l1") });
  });

  it("does not leak the message of an unexpected error", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const caller = callerFor(createContext({ userId: "u1", deps }));
    const error = await caller.explode().catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
    expect((error as Error).message).not.toContain("hunter2");
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("reports an input that fails the schema as BAD_REQUEST", async () => {
    const caller = callerFor(createContext({ userId: "u1", deps }));
    await expect(caller.echo({ n: "x" as unknown as number })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("does not need the database to answer a call that never touches it", () => {
    expect(() => createContext({ userId: null })).not.toThrow();
  });
});
