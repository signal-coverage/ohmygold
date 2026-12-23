import { TRPCClientError } from "@trpc/client";
import type { AppRouter } from "@/server/api/root";

/** The error the client throws when the server rejects a request. */
export function apiError(message: string, data: { code: string; appCode?: string }): TRPCClientError<AppRouter> {
  return new TRPCClientError(message, { result: { error: { message, code: -32000, data } } } as never);
}
