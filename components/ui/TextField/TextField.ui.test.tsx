import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TextField } from "@/components/ui/TextField";

describe("TextField", () => {
  it("associates its label and reports typing as text", async () => {
    const onChange = vi.fn();
    render(<TextField label="Name" value="" onChange={onChange} />);
    await userEvent.type(screen.getByLabelText("Name"), "a");
    expect(onChange).toHaveBeenCalledWith("a");
  });

  it("describes the input with its help text", () => {
    render(<TextField label="Name" description="Shown in reports" value="" onChange={() => {}} />);
    expect(screen.getByLabelText("Name")).toHaveAccessibleDescription("Shown in reports");
  });

  it("marks the input invalid and describes it with the error", () => {
    render(<TextField label="Name" errorMessage="Enter a name" value="" onChange={() => {}} />);
    const input = screen.getByLabelText("Name");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription("Enter a name");
  });

  it("can be required and disabled", () => {
    render(<TextField label="Name" isRequired isDisabled value="" onChange={() => {}} />);
    const input = screen.getByRole("textbox", { name: /Name/ });
    expect(input).toBeDisabled();
    expect(input).toBeRequired();
  });
});
