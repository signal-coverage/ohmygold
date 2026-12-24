import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/components/ui/LocaleProvider";
import { TimeField, type TimeFieldProps } from "@/components/ui/TimeField";
import { clearField, fieldBox, segmentsOf, timeValue, typeTime } from "@/lib/testing/user";

function setup({ value: initial = "14:30", ...props }: Partial<TimeFieldProps> = {}) {
  const onChange = vi.fn();
  function Kept() {
    const [value, setValue] = useState(initial);
    return (
      <TimeField
        label="Hora"
        {...props}
        value={value}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
      />
    );
  }
  render(<Kept />, { wrapper: LocaleProvider });
  return { onChange };
}

const field = () => fieldBox("Hora");

describe("TimeField", () => {
  it("reads in 24 hours, as hh:mm", () => {
    setup({ value: "09:05" });
    expect(field()).toHaveTextContent("09:05");
    expect(segmentsOf("Hora").map((segment) => segment.dataset.type)).toEqual(["hour", "minute"]);
  });

  it("is typed and reported as HH:MM", async () => {
    const { onChange } = setup();
    await typeTime("Hora", "23:45");
    expect(onChange).toHaveBeenLastCalledWith("23:45");
    expect(timeValue("Hora")).toBe("23:45");
  });

  it("reports nothing once it is deleted", async () => {
    const { onChange } = setup();
    await clearField("Hora");
    expect(onChange).toHaveBeenLastCalledWith("");
  });

  it("reports nothing when it is left with a part of it deleted", async () => {
    const { onChange } = setup();
    await userEvent.click(segmentsOf("Hora")[1]!);
    await userEvent.keyboard("{Backspace}{Backspace}");
    expect(onChange).not.toHaveBeenCalledWith("");
    await userEvent.click(document.body);
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(field()).toHaveTextContent("––:––");
  });

  it("is described by its error and can be disabled", () => {
    setup({ errorMessage: "Esa hora no existe.", isDisabled: true });
    expect(field()).toHaveAccessibleDescription(/Esa hora no existe\./);
    for (const segment of segmentsOf("Hora")) expect(segment).toHaveAttribute("aria-disabled", "true");
  });
});
