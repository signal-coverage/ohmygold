import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CategoryIcon } from "@/components/CategoryIcon";
import { HealthIcon, OtherIcon, TransferIcon } from "@/components/icons";

const drawing = (ui: React.ReactNode) => render(ui).container.querySelector("svg")!.innerHTML;

describe("CategoryIcon", () => {
  it("takes its look from the icon and colour given", () => {
    expect(drawing(<CategoryIcon icon="health" colour="sky" />)).toBe(drawing(<HealthIcon />));
    expect(drawing(<CategoryIcon icon="health" colour="sky" isMove />)).toBe(drawing(<HealthIcon />));
    const { container } = render(<CategoryIcon icon="health" colour="sky" />);
    expect(container.firstElementChild).toHaveClass("bg-sky-500/15", "text-sky-600");
  });

  it("gives what has no category the generic icon", () => {
    expect(drawing(<CategoryIcon />)).toBe(drawing(<OtherIcon />));
  });

  it("draws a movement between own accounts as a transfer", () => {
    expect(drawing(<CategoryIcon isMove />)).toBe(drawing(<TransferIcon />));
  });

  it("is decoration: the words beside it say which category it is", () => {
    const { container } = render(<CategoryIcon />);
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
  });
});
