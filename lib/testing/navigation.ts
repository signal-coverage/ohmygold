import { useSyncExternalStore } from "react";
import { vi } from "vitest";

const listeners = new Set<() => void>();
let query = "";

/** A router whose `push` and `replace` really change the query string, for a page that keeps its state there. */
export const nav = {
  get query() {
    return query;
  },
  go(href: string) {
    query = href.split("?")[1] ?? "";
    for (const listener of listeners) listener();
  },
  push: vi.fn((href: string) => nav.go(href)),
  replace: vi.fn((href: string) => nav.go(href)),
  reset(next = "") {
    query = next;
    nav.push.mockClear();
    nav.replace.mockClear();
  },
};

/** Use as `vi.mock("next/navigation", async () => (await import("@/lib/testing/navigation")).navigationMock(path))`. */
export function navigationMock(pathname: string) {
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return {
    useRouter: () => nav,
    usePathname: () => pathname,
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(subscribe, () => query)),
  };
}
