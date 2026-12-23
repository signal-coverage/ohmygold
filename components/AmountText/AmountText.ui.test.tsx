import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AmountText } from "@/components/AmountText";

describe("AmountText", () => {
  it("shows the sign as text and reinforces it with a colour", () => {
    render(
      <>
        <AmountText value="1234.5" currency="USD" scale={2} signDisplay="always" />
        <AmountText value="-1234.5" currency="USD" scale={2} signDisplay="always" />
      </>,
    );
    expect(screen.getByText("+1,234.50 USD")).toHaveClass("text-success-soft-foreground");
    expect(screen.getByText("-1,234.50 USD")).toHaveClass("text-danger-soft-foreground");
  });

  it("leaves a plain balance and a zero uncoloured, and the currency optional", () => {
    render(
      <>
        <AmountText value="10" scale={2} />
        <AmountText value="0" scale={2} signDisplay="always" />
      </>,
    );
    expect(screen.getByText("10.00").className).not.toMatch(/success|danger/);
    expect(screen.getByText("0.00").className).not.toMatch(/success|danger/);
  });
});
