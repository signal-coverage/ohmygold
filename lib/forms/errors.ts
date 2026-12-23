const UNREACHABLE = "The server could not be reached. Check your connection and try again.";
const UNKNOWN = "Something went wrong. Try again.";

/** tRPC sends rejected input as a JSON list of Zod issues; everything else the API says is already written for people. */
function issueMessages(message: string): string | undefined {
  if (!message.startsWith("[")) return undefined;
  try {
    const issues = JSON.parse(message) as { message?: unknown }[];
    return issues.flatMap((issue) => (typeof issue.message === "string" ? [issue.message] : [])).join(" ") || undefined;
  } catch {
    return undefined;
  }
}

/** The sentence to show for whatever a submit threw. */
export function submitErrorMessage(error: unknown): string {
  if (!(error instanceof Error) || error.message === "") return UNKNOWN;
  if (/^(Failed to fetch|fetch failed|Load failed|NetworkError)/.test(error.message)) return UNREACHABLE;
  return issueMessages(error.message) ?? error.message;
}
