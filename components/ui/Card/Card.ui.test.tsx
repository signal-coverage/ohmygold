import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Card } from "@/components/ui/Card";

describe("Card", () => {
  it("renders its title as a heading with its description, content and footer", () => {
    render(
      <Card title="Net worth" description="At closing rates" footer={<span>As of today</span>}>
        <p>1,000.00</p>
      </Card>,
    );
    expect(screen.getByRole("heading", { level: 2, name: "Net worth" })).toBeInTheDocument();
    expect(screen.getByText("At closing rates")).toBeInTheDocument();
    expect(screen.getByText("1,000.00")).toBeInTheDocument();
    expect(screen.getByText("As of today")).toBeInTheDocument();
  });
});
