import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Skeleton } from "@/components/ui/Skeleton";

describe("Skeleton", () => {
  it("announces loading once however many lines it draws", () => {
    render(<Skeleton lines={3} label="Loading accounts" />);
    const status = screen.getByRole("status", { name: "Loading accounts" });
    expect(status.children).toHaveLength(3);
    for (const line of status.children) expect(line).toHaveAttribute("aria-hidden", "true");
  });
});
