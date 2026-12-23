import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Checkbox } from "@/components/ui/Checkbox";

describe("Checkbox", () => {
  it("is named by its label and reports the new state", async () => {
    const onChange = vi.fn();
    render(<Checkbox label="Show closed accounts" isSelected={false} onChange={onChange} />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Show closed accounts" }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("can be disabled", () => {
    render(<Checkbox label="Show closed accounts" isSelected isDisabled onChange={() => {}} />);
    const box = screen.getByRole("checkbox", { name: "Show closed accounts" });
    expect(box).toBeDisabled();
    expect(box).toBeChecked();
  });
});
