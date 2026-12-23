"use client";

import { useAuth } from "@clerk/nextjs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink } from "@trpc/client";
import { useState, type ReactNode } from "react";
import { wallClock } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { WALL_CLOCK_HEADER } from "@/server/api/wall-clock";

const newQueryClient = () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } });

/**
 * One cache per user. It lives above the sign-in page, so without this the next person to sign in would see the books of
 * the last one. The user is undefined while Clerk does not know yet, which is no change.
 */
function useUserCache() {
  const { userId } = useAuth();
  const [cache, setCache] = useState(() => ({ id: 0, userId, queryClient: newQueryClient() }));
  if (userId !== undefined && userId !== cache.userId) {
    setCache(cache.userId === undefined ? { ...cache, userId } : { id: cache.id + 1, userId, queryClient: newQueryClient() });
  }
  return cache;
}

export function TRPCProvider({ children }: { children: ReactNode }) {
  const { id, queryClient } = useUserCache();
  const [client] = useState(() => trpc.createClient({ links: [httpBatchLink({ url: "/api/trpc", headers: () => ({ [WALL_CLOCK_HEADER]: wallClock() }) })] }));
  // The key starts the pages over: a mounted query holds on to its old client, and a hidden route to its data and drafts.
  return (
    <trpc.Provider key={id} client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </trpc.Provider>
  );
}
