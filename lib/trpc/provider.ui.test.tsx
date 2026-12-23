import { useQuery } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCProvider } from "@/lib/trpc/provider";

const session = vi.hoisted(() => ({ userId: undefined as string | null | undefined }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => ({ userId: session.userId }) }));

const answer = vi.fn<() => Promise<string>>();
/** Stays mounted while the user changes, as a page does. */
function Books() {
  const { data } = useQuery({ queryKey: ["books"], queryFn: answer });
  return <p>{data ?? "Nothing cached"}</p>;
}
const app = () => (
  <TRPCProvider>
    <Books />
  </TRPCProvider>
);

beforeEach(() => {
  session.userId = undefined;
  answer.mockReset().mockReturnValue(new Promise(() => {}));
});

describe("TRPCProvider", () => {
  it.each([
    ["signs out", null],
    ["is replaced by another", "user_b"],
  ])("forgets what it cached when the user %s", async (_how, next) => {
    session.userId = "user_a";
    answer.mockResolvedValueOnce("Books of A");
    const { rerender } = render(app());
    await screen.findByText("Books of A");
    session.userId = next;
    rerender(app());
    expect(screen.getByText("Nothing cached")).toBeInTheDocument();
    expect(answer).toHaveBeenCalledTimes(2);
  });

  it("forgets it too when the session is unknown for a moment in between", async () => {
    session.userId = "user_a";
    answer.mockResolvedValueOnce("Books of A");
    const { rerender } = render(app());
    await screen.findByText("Books of A");
    for (const next of [undefined, "user_b"]) {
      session.userId = next;
      rerender(app());
    }
    expect(screen.getByText("Nothing cached")).toBeInTheDocument();
  });

  it("keeps what it read while the session was still loading", async () => {
    answer.mockResolvedValueOnce("Books of A");
    const { rerender } = render(app());
    await screen.findByText("Books of A");
    session.userId = "user_a";
    rerender(app());
    expect(screen.getByText("Books of A")).toBeInTheDocument();
    expect(answer).toHaveBeenCalledTimes(1);
  });
});
