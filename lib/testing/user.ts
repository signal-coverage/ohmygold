import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Someone who does not pause between actions. user-event otherwise waits on a timer between every key and pointer step,
 * about 15 ms each on Windows: half of what a long form test takes, and enough to time out under a full run.
 */
export const quickUser = () => userEvent.setup({ delay: null });

/** The button that opens the Select named `label`. Its accessible name is its value followed by its label. */
export function selectTrigger(label: string): HTMLElement {
  return screen.getByRole("button", { name: new RegExp(`(^| )${escape(label)}$`) });
}

/** Opens the Select named `label` and picks `option`. */
export async function choose(label: string, option: string): Promise<void> {
  await quickUser().click(selectTrigger(label));
  await quickUser().click(await screen.findByRole("option", { name: option }));
}

/** The labels a Select offers. Closes it again. */
export async function optionsOf(label: string): Promise<(string | null)[]> {
  await quickUser().click(selectTrigger(label));
  const labels = (await screen.findAllByRole("option")).map((option) => option.textContent);
  await quickUser().keyboard("{Escape}");
  return labels;
}

/** Where to look for a field: the whole screen, or `within(...)` a part of it. */
type Scope = Pick<typeof screen, "getAllByRole">;

/** The box of the date or time field named `label`. A time field has two groups of that name: this is the inner one. */
export function fieldBox(label: string, scope: Scope = screen): HTMLElement {
  return scope.getAllByRole("group", { name: label }).at(-1)!;
}

/** The parts of the date or time field named `label`, in the order they are read. */
export function segmentsOf(label: string, scope?: Scope): HTMLElement[] {
  return within(fieldBox(label, scope)).getAllByRole("spinbutton");
}

/** What a date field holds, as `YYYY-MM-DD`; empty while a part of it is. */
export function dateValue(label: string, scope?: Scope): string {
  const parts = Object.fromEntries(segmentsOf(label, scope).map((segment) => [segment.dataset.type, segment.getAttribute("aria-valuenow")]));
  const { year, month, day } = parts;
  return year && month && day ? `${year.padStart(4, "0")}-${month.padStart(2, "0")}-${day.padStart(2, "0")}` : "";
}

/** What a time field holds, as `HH:MM`; empty while a part of it is. */
export function timeValue(label: string, scope?: Scope): string {
  const parts = Object.fromEntries(segmentsOf(label, scope).map((segment) => [segment.dataset.type, segment.getAttribute("aria-valuenow")]));
  return parts.hour && parts.minute ? `${parts.hour.padStart(2, "0")}:${parts.minute.padStart(2, "0")}` : "";
}

/** Types a `YYYY-MM-DD` into the date field as it reads: day, month, year. */
export async function typeDate(label: string, value: string, scope?: Scope): Promise<void> {
  const [year, month, day] = value.split("-");
  await quickUser().click(segmentsOf(label, scope)[0]!);
  await quickUser().keyboard(`${day}${month}${year}`);
}

/** Types an `HH:MM` into the time field. */
export async function typeTime(label: string, value: string, scope?: Scope): Promise<void> {
  await quickUser().click(segmentsOf(label, scope)[0]!);
  await quickUser().keyboard(value.replace(":", ""));
}

/** Empties every part of a date or time field, as a person does: with the delete key. */
export async function clearField(label: string, scope?: Scope): Promise<void> {
  for (const segment of segmentsOf(label, scope)) {
    await quickUser().click(segment);
    // One more press than it has digits would move to the part before.
    await quickUser().keyboard("{Backspace}".repeat(segment.getAttribute("aria-valuenow")?.length ?? 0));
  }
}
