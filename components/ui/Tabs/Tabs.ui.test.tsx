import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Tabs } from "@/components/ui/Tabs";

const ITEMS = [
  { id: "income", label: "Income", content: <p>Income form</p> },
  { id: "expense", label: "Expense", content: <p>Expense form</p> },
];

describe("Tabs", () => {
  it("shows the first panel and switches with the keyboard", async () => {
    render(<Tabs label="Operation type" items={ITEMS} />);
    expect(screen.getByRole("tablist", { name: "Operation type" })).toBeInTheDocument();
    expect(screen.getByRole("tabpanel", { name: "Income" })).toHaveTextContent("Income form");
    await userEvent.tab();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Expense" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Expense" })).toHaveTextContent("Expense form");
  });

  it("narrows its tabs when they are fitted, for several in little room", () => {
    const { rerender } = render(<Tabs label="Operation type" items={ITEMS} />);
    expect(screen.getByRole("tab", { name: "Income" })).not.toHaveClass("text-xs");
    rerender(<Tabs label="Operation type" items={ITEMS} isFitted />);
    expect(screen.getByRole("tab", { name: "Income" })).toHaveClass("px-1.5", "text-xs", "xl:text-sm");
  });
});
