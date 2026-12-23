import { TRPCError } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { createContext } from "@/server/api/trpc";
import { appRouter } from "@/server/api/root";
import { WALL_CLOCK_HEADER } from "@/server/api/wall-clock";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";

export const TRPC_ENDPOINT = "/api/trpc";

export interface TrpcHandlerOptions {
  /** Who is calling. The transport (Clerk, in the app) answers; this layer never inspects credentials. */
  readonly resolveUserId: (req: Request) => Promise<string | null>;
  /** Tests inject in-memory dependencies; the app leaves it out and gets the composition root. */
  readonly deps?: UseCaseDeps;
}

/** A Fetch-API handler for the whole router: `(Request) => Response`, usable as a Next route handler. */
export function createTrpcHandler(options: TrpcHandlerOptions): (req: Request) => Promise<Response> {
  return (req) =>
    fetchRequestHandler({
      endpoint: TRPC_ENDPOINT,
      req,
      router: appRouter,
      createContext: async () => {
        let userId: string | null;
        try {
          userId = await options.resolveUserId(req);
        } catch (error) {
          // The original may carry provider details; log it here and give the caller nothing to read.
          console.error("tRPC: resolving the user failed", error);
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Error interno del servidor." });
        }
        const wallClock = req.headers.get(WALL_CLOCK_HEADER);
        return createContext(options.deps === undefined ? { userId, wallClock } : { userId, deps: options.deps, wallClock });
      },
    });
}
