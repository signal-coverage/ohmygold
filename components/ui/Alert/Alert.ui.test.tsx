import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Alert } from "@/components/ui/Alert";

describe("Alert", () => {
  it("interrupts for a danger and stays polite for the rest", () => {
    const { rerender } = render(
      <Alert tone="danger" title="No rate for USD/ARS">
        Add the rate to continue.
      </Alert>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("No rate for USD/ARS");
    expect(screen.getByRole("alert")).toHaveTextContent("Add the rate to continue.");
    rerender(<Alert tone="warning" title="Possible duplicate" />);
    expect(screen.getByRole("status")).toHaveTextContent("Possible duplicate");
  });

  it("renders an action next to the message", () => {
    render(<Alert tone="info" title="Archived" action={<button type="button">Undo</button>} />);
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
  });
});
