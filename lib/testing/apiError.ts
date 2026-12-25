import { TRPCClientError } from "@trpc/client";
import type { AppRouter } from "@/server/api/root";
import type { BelowZeroAccount } from "@/server/domain";

/** The error the client throws when the server rejects a request. */
export function apiError(message: string, data: { code: string; appCode?: string; belowZero?: BelowZeroAccount[] }): TRPCClientError<AppRouter> {
  return new TRPCClientError(message, { result: { error: { message, code: -32000, data } } } as never);
}
