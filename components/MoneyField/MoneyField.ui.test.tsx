import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { MoneyField } from "@/components/MoneyField";

function Harness({ errorMessage, scale = 2 }: { errorMessage?: string; scale?: number }) {
  const [value, setValue] = useState("");
  return <MoneyField label="Amount" currency="USD" scale={scale} value={value} onChange={setValue} errorMessage={errorMessage} />;
}

describe("MoneyField", () => {
  it("is a text field named with its currency, so nothing turns the amount into a number", async () => {
    render(<Harness scale={18} />);
    const input = screen.getByRole("textbox", { name: "Amount (USD)" });
    expect(input).toHaveAttribute("type", "text");
    expect(input).toHaveAttribute("inputmode", "decimal");
    await userEvent.type(input, "0.000000000000000001");
    expect(input).toHaveValue("0.000000000000000001");
  });

  it.each([
    ["1e5", /without an exponent/],
    ["-5", /positive amount/],
    ["١٢٣", /digits 0 to 9/],
    ["1.234", /at most 2 decimals/],
  ])("explains why %s is rejected once the reader leaves the field, not while typing", async (text, message) => {
    render(<Harness />);
    const input = screen.getByRole("textbox", { name: "Amount (USD)" });
    await userEvent.type(input, text);
    expect(input).toBeValid();
    await userEvent.tab();
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(message);
  });

  it("does not complain about a field left empty, and shows the form's own error first", async () => {
    const { rerender } = render(<Harness />);
    const input = screen.getByRole("textbox", { name: "Amount (USD)" });
    await userEvent.click(input);
    await userEvent.tab();
    expect(input).toBeValid();
    await userEvent.type(input, "-5");
    await userEvent.tab();
    rerender(<Harness errorMessage="Not enough balance" />);
    expect(input).toHaveAccessibleDescription("Not enough balance");
  });
});
