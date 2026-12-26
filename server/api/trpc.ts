import { initTRPC, TRPCError } from "@trpc/server";
import "@/server/application/zod-locale";
import { getDeps } from "@/server/api/composition";
import { toTrpcError } from "@/server/api/errors";
import { withWallClock } from "@/server/api/wall-clock";
import { ApplicationError, BalanceBelowZeroError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import { DomainError } from "@/server/domain";

export interface Context {
  /** The authenticated user, or null. The transport layer (Clerk) decides it; nothing else does. */
  readonly userId: string | null;
  /** Resolved on demand, so a request that never reaches the database never needs its configuration. */
  readonly getDeps: () => UseCaseDeps;
}

export function createContext(opts: { userId: string | null; deps?: UseCaseDeps; wallClock?: string | null }): Context {
  return {
    userId: opts.userId,
    getDeps: () => {
      const deps = opts.deps ?? getDeps();
      return { ...deps, clock: withWallClock(deps.clock, opts.wallClock ?? null) };
    },
  };
}

const t = initTRPC.context<Context>().create({
  errorFormatter({ shape, error }) {
    const cause = error.cause;
    const appCode = cause instanceof ApplicationError || cause instanceof DomainError ? cause.code : undefined;
    // What the screen needs to ask before going below zero.
    const belowZero = cause instanceof BalanceBelowZeroError ? cause.accounts : undefined;
    return { ...shape, data: { ...shape.data, appCode, ...(belowZero !== undefined && { belowZero }) } };
  },
});

/** Every procedure runs inside this: whatever it throws leaves through `toTrpcError`. */
const mapErrors = t.middleware(async ({ next }) => {
  const result = await next();
  if (result.ok) return result;
  const original = result.error.cause;
  // tRPC wraps whatever a procedure throws; input validation and our own TRPCErrors arrive unwrapped.
  if (original instanceof Error && !(original instanceof TRPCError) && result.error.code === "INTERNAL_SERVER_ERROR") throw toTrpcError(original);
  throw result.error;
});

const authenticated = t.middleware(({ ctx, next }) => {
  if (ctx.userId === null) throw new TRPCError({ code: "UNAUTHORIZED", message: "Inicie sesión para continuar." });
  const actor: Actor = { userId: ctx.userId };
  return next({ ctx: { actor } });
});

export const router = t.router;
export const createCallerFactory = t.createCallerFactory;
export const publicProcedure = t.procedure.use(mapErrors);
export const protectedProcedure = publicProcedure.use(authenticated);
