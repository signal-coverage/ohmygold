import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DateTimeField } from "@/components/DateTimeField";

const VALUE = { date: "2026-12-23", time: "14:30" };

describe("DateTimeField", () => {
  it("groups a date and a time under one name and says which timezone they are in", () => {
    render(<DateTimeField label="Effective at" timezone="America/New_York" value={VALUE} onChange={() => {}} />);
    const group = within(screen.getByRole("group", { name: "Effective at" }));
    expect(group.getByLabelText("Date")).toHaveValue("2026-12-23");
    expect(group.getByLabelText("Time")).toHaveValue("14:30");
    expect(screen.getByRole("group", { name: "Effective at" })).toHaveAccessibleDescription("In the ledger's timezone, America/New_York.");
  });

  it("changes one part and keeps the other", () => {
    const onChange = vi.fn();
    render(<DateTimeField label="Effective at" timezone="UTC" value={VALUE} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-12-24" } });
    expect(onChange).toHaveBeenLastCalledWith({ date: "2026-12-24", time: "14:30" });
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "09:00" } });
    expect(onChange).toHaveBeenLastCalledWith({ date: "2026-12-23", time: "09:00" });
  });

  it("shows its error and can be disabled", () => {
    render(<DateTimeField label="Effective at" timezone="UTC" value={VALUE} onChange={() => {}} errorMessage="The period is locked" isDisabled />);
    expect(screen.getByLabelText("Date")).toHaveAccessibleDescription("The period is locked");
    expect(screen.getByLabelText("Date")).toBeDisabled();
    expect(screen.getByLabelText("Time")).toBeDisabled();
  });
});
