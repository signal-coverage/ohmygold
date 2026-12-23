import { act, render, renderHook, screen } from "@testing-library/react";
import { Activity } from "react";
import { describe, expect, it } from "vitest";
import { useDialog } from "@/lib/ui/dialog";

describe("useDialog", () => {
  it("holds what the dialog is about while it is open", () => {
    const { result } = renderHook(() => useDialog<string>());
    expect(result.current.subject).toBeUndefined();
    act(() => result.current.open("a"));
    expect(result.current.subject).toBe("a");
    act(() => result.current.close());
    expect(result.current.subject).toBeUndefined();
  });

  it("closes when the router hides the page, so it is not open on the way back", () => {
    function Page() {
      const dialog = useDialog<string>();
      return <button onClick={() => dialog.open("a")}>{dialog.subject ?? "closed"}</button>;
    }
    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <Page />
      </Activity>
    );
    const { rerender } = render(page("visible"));
    act(() => screen.getByRole("button").click());
    expect(screen.getByText("a")).toBeInTheDocument();
    rerender(page("hidden"));
    rerender(page("visible"));
    expect(screen.getByText("closed")).toBeInTheDocument();
  });
});
