import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderResult } from "@testing-library/react";
import { TRPCClientError, type TRPCLink } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import type { ReactNode } from "react";
import { ToastProvider } from "@/components/ui/Toast";
import { trpc } from "@/lib/trpc/client";
import type { AppRouter } from "@/server/api/root";

/** Answers by procedure path, such as `"ledger.list"`. Throw `apiError(...)` to reject like the server does. */
export type ApiHandlers = Record<string, (input: never) => unknown>;

export interface ApiCall {
  path: string;
  input: unknown;
}

export function apiError(message: string, data: { code: string; appCode?: string }): TRPCClientError<AppRouter> {
  return new TRPCClientError(message, { result: { error: { message, code: -32000, data } } } as never);
}

function fakeLink(handlers: ApiHandlers, calls: ApiCall[]): TRPCLink<AppRouter> {
  return () =>
    ({ op }) =>
      observable((observer) => {
        calls.push({ path: op.path, input: op.input });
        const handler = handlers[op.path];
        Promise.resolve()
          .then(() => {
            if (!handler) throw new Error(`No handler for ${op.path}`);
            return handler(op.input as never);
          })
          .then(
            (data) => {
              observer.next({ result: { type: "data", data: data as never } });
              observer.complete();
            },
            (error) => observer.error(error instanceof TRPCClientError ? error : TRPCClientError.from(error)),
          );
      });
}

/** Renders inside the real tRPC and React Query providers, with the network replaced by `handlers`. */
export function renderWithApi(ui: ReactNode, handlers: ApiHandlers): RenderResult & { calls: ApiCall[]; queryClient: QueryClient } {
  const calls: ApiCall[] = [];
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } });
  const client = trpc.createClient({ links: [fakeLink(handlers, calls)] });
  const result = render(ui, {
    wrapper: ({ children }) => (
      <trpc.Provider client={client} queryClient={queryClient}>
        <QueryClientProvider client={queryClient}>
          <ToastProvider>{children}</ToastProvider>
        </QueryClientProvider>
      </trpc.Provider>
    ),
  });
  return { ...result, calls, queryClient };
}
