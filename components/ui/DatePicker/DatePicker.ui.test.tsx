import { render, screen, within } from "@testing-library/react";
import { resetLocalTimeZone, setLocalTimeZone } from "@internationalized/date";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DatePicker, type DatePickerProps } from "@/components/ui/DatePicker";
import { LocaleProvider } from "@/components/ui/LocaleProvider";
import { clearField, dateValue, segmentsOf, typeDate } from "@/lib/testing/user";

afterEach(() => {
  vi.unstubAllEnvs();
  resetLocalTimeZone();
});

/** As the app gives it: inside its Spanish locale, keeping what it is told. */
function setup({ value: initial = "2026-01-05", ...props }: Partial<DatePickerProps> = {}) {
  const onChange = vi.fn();
  function Kept() {
    const [value, setValue] = useState(initial);
    return (
      <DatePicker
        label="Fecha"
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

const field = () => screen.getByRole("group", { name: "Fecha" });
const openCalendar = () => userEvent.click(within(field()).getByRole("button", { name: /Calendario/ }));
const calendarDay = (name: RegExp) => screen.getByRole("button", { name });

describe("DatePicker", () => {
  it("reads as dd/mm/aaaa, and is named by its label", () => {
    setup();
    expect(field()).toHaveTextContent("05/01/2026");
    expect(segmentsOf("Fecha").map((segment) => segment.dataset.type)).toEqual(["day", "month", "year"]);
  });

  it("says dd, mm and aaaa while it is empty", () => {
    setup({ value: "" });
    expect(field()).toHaveTextContent("dd/mm/aaaa");
    expect(dateValue("Fecha")).toBe("");
  });

  it("is typed day first and reported as YYYY-MM-DD", async () => {
    const { onChange } = setup();
    await typeDate("Fecha", "2026-03-09");
    expect(onChange).toHaveBeenLastCalledWith("2026-03-09");
    expect(field()).toHaveTextContent("09/03/2026");
  });

  it("reports nothing once every part is deleted", async () => {
    const { onChange } = setup();
    await clearField("Fecha");
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(field()).toHaveTextContent("dd/mm/aaaa");
  });

  // The field would go on holding the old date while showing part of it, and that date would be saved.
  it("reports nothing when it is left with a part of it deleted", async () => {
    const { onChange } = setup();
    await userEvent.click(segmentsOf("Fecha")[0]!);
    await userEvent.keyboard("{Backspace}{Backspace}");
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(document.body);
    expect(onChange).toHaveBeenCalledExactlyOnceWith("");
    expect(field()).toHaveTextContent("dd/mm/aaaa");
  });

  it("keeps what it holds while the focus goes from one part to another, or to the calendar", async () => {
    const { onChange } = setup();
    const [day, month] = segmentsOf("Fecha");
    await userEvent.click(day!);
    await userEvent.keyboard("{Backspace}{Backspace}");
    await userEvent.click(month!);
    await openCalendar();
    expect(onChange).not.toHaveBeenCalled();
  });

  // A day has no time and no zone: neither end of the world may move it.
  it.each(["Pacific/Kiritimati", "Pacific/Pago_Pago"])("picks in its calendar the very day that is pressed, in %s", async (zone) => {
    // Both, as the calendar keeps the zone it first saw.
    vi.stubEnv("TZ", zone);
    setLocalTimeZone(zone);
    const { onChange } = setup();
    await openCalendar();
    await userEvent.click(calendarDay(/jueves, 1 de enero de 2026/));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("2026-01-01");
    expect(field()).toHaveTextContent("01/01/2026");
  });

  it("keeps the calendar to the days between the first and the last", async () => {
    setup({ min: "2026-01-03", max: "2026-01-10" });
    await openCalendar();
    expect(calendarDay(/, 2 de enero de 2026/)).toHaveAttribute("aria-disabled", "true");
    expect(calendarDay(/11 de enero de 2026/)).toHaveAttribute("aria-disabled", "true");
    expect(calendarDay(/10 de enero de 2026/)).not.toHaveAttribute("aria-disabled");
  });

  // What is wrong with a date is the form's to say: typing a year goes through years the range does not hold.
  it("adds no message of its own about a day outside that range", () => {
    setup({ value: "0002-01-05", min: "1900-01-01" });
    expect(field()).not.toHaveAccessibleDescription(/1900/);
    expect(document.body).not.toHaveTextContent(/1900/);
  });

  it("is described by its help and by its error, and can be disabled", () => {
    setup({ description: "El último día.", errorMessage: "Ese día no existe.", isDisabled: true });
    expect(field()).toHaveAccessibleDescription(/Ese día no existe\./);
    expect(screen.getByText("El último día.")).toBeInTheDocument();
    for (const segment of segmentsOf("Fecha")) expect(segment).toHaveAttribute("aria-disabled", "true");
  });
});
