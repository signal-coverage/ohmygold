/** The reader may not see this any more: signed out, no longer a member, or it is gone. */
const NO_ACCESS_CODES: ReadonlySet<unknown> = new Set(["UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND"]);

/** Whether an error takes back what was already read. Any other one only means a refresh failed, and the cached data still stands. */
export function isAccessLost(error: unknown): boolean {
  const data = error instanceof Error && "data" in error ? (error.data as { code?: unknown } | null | undefined) : undefined;
  return NO_ACCESS_CODES.has(data?.code);
}
