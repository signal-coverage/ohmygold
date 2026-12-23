import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge } from "@/components/ui/Badge";

describe("Badge", () => {
  it("says its status in words, not only in colour", () => {
    render(<Badge tone="warning">Reversed</Badge>);
    expect(screen.getByText("Reversed")).toBeInTheDocument();
  });
});
