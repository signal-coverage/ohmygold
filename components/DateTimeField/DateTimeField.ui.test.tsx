import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DateTimeField } from "@/components/DateTimeField";

const VALUE = { date: "2026-12-23", time: "14:30" };

describe("DateTimeField", () => {
  it("groups a date and a time under one name and mentions no timezone", () => {
    render(<DateTimeField label="Effective at" value={VALUE} onChange={() => {}} />);
    const group = within(screen.getByRole("group", { name: "Effective at" }));
    expect(group.getByLabelText("Fecha")).toHaveValue("2026-12-23");
    expect(group.getByLabelText("Hora")).toHaveValue("14:30");
    expect(screen.getByRole("group", { name: "Effective at" })).not.toHaveAccessibleDescription();
    expect(document.body).not.toHaveTextContent(/timezone|zona horaria/i);
  });

  it("changes one part and keeps the other", () => {
    const onChange = vi.fn();
    render(<DateTimeField label="Effective at" value={VALUE} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2026-12-24" } });
    expect(onChange).toHaveBeenLastCalledWith({ date: "2026-12-24", time: "14:30" });
    fireEvent.change(screen.getByLabelText("Hora"), { target: { value: "09:00" } });
    expect(onChange).toHaveBeenLastCalledWith({ date: "2026-12-23", time: "09:00" });
  });

  it("shows its error and can be disabled", () => {
    render(<DateTimeField label="Effective at" value={VALUE} onChange={() => {}} errorMessage="The period is locked" isDisabled />);
    expect(screen.getByLabelText("Fecha")).toHaveAccessibleDescription("The period is locked");
    expect(screen.getByLabelText("Fecha")).toBeDisabled();
    expect(screen.getByLabelText("Hora")).toBeDisabled();
  });
});
