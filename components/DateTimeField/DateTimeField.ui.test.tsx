import { render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { DateTimeField, type DateTimeFieldProps } from "@/components/DateTimeField";
import { LocaleProvider } from "@/components/ui/LocaleProvider";
import { dateValue, segmentsOf, timeValue, typeDate, typeTime } from "@/lib/testing/user";

const VALUE = { date: "2026-12-23", time: "14:30" };

function setup(props: Partial<DateTimeFieldProps> = {}) {
  const onChange = vi.fn();
  function Kept() {
    const [value, setValue] = useState(VALUE);
    return (
      <DateTimeField
        label="Effective at"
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

const pair = () => within(screen.getByRole("group", { name: "Effective at" }));

describe("DateTimeField", () => {
  it("groups a date and a time under one name and mentions no timezone", () => {
    setup();
    expect(dateValue("Fecha", pair())).toBe("2026-12-23");
    expect(timeValue("Hora", pair())).toBe("14:30");
    expect(screen.getByRole("group", { name: "Effective at" })).not.toHaveAccessibleDescription();
    expect(document.body).not.toHaveTextContent(/timezone|zona horaria/i);
  });

  it("changes the date and keeps the time", async () => {
    const { onChange } = setup();
    await typeDate("Fecha", "2026-12-24");
    expect(onChange).toHaveBeenLastCalledWith({ date: "2026-12-24", time: "14:30" });
  });

  it("changes the time and keeps the date", async () => {
    const { onChange } = setup();
    await typeTime("Hora", "09:00");
    expect(onChange).toHaveBeenLastCalledWith({ date: "2026-12-23", time: "09:00" });
  });

  it("shows its error and can be disabled", () => {
    setup({ errorMessage: "The period is locked", isDisabled: true });
    expect(screen.getByRole("group", { name: "Fecha" })).toHaveAccessibleDescription(/The period is locked/);
    for (const label of ["Fecha", "Hora"]) {
      for (const segment of segmentsOf(label)) expect(segment).toHaveAttribute("aria-disabled", "true");
    }
  });
});
