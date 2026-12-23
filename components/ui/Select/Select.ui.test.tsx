import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Select } from "@/components/ui/Select";

const OPTIONS = [
  { value: "USD", label: "US dollar" },
  { value: "ARS", label: "Argentine peso" },
];

describe("Select", () => {
  it("is named by its label and reports the chosen value", async () => {
    const onChange = vi.fn();
    render(<Select label="Currency" options={OPTIONS} value={null} onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: /Currency/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Argentine peso" }));
    expect(onChange).toHaveBeenCalledWith("ARS");
  });

  it("shows the current value", () => {
    render(<Select label="Currency" options={OPTIONS} value="USD" onChange={() => {}} />);
    expect(screen.getByRole("button", { name: /Currency/ })).toHaveTextContent("US dollar");
  });

  it("can be operated with the keyboard only", async () => {
    const onChange = vi.fn();
    render(<Select label="Currency" options={OPTIONS} value={null} onChange={onChange} />);
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("listbox");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("describes itself with its error and can be disabled", () => {
    const { rerender } = render(<Select label="Currency" options={OPTIONS} value={null} onChange={() => {}} errorMessage="Choose a currency" />);
    expect(screen.getByText("Choose a currency")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Currency/ })).toHaveAccessibleDescription(/Choose a currency/);
    rerender(<Select label="Currency" options={OPTIONS} value={null} onChange={() => {}} isDisabled />);
    expect(screen.getByRole("button", { name: /Currency/ })).toBeDisabled();
  });
});
