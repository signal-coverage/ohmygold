import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The button that opens the Select named `label`. Its accessible name is its value followed by its label. */
export function selectTrigger(label: string): HTMLElement {
  return screen.getByRole("button", { name: new RegExp(`(^| )${escape(label)}$`) });
}

/** Opens the Select named `label` and picks `option`. */
export async function choose(label: string, option: string): Promise<void> {
  await userEvent.click(selectTrigger(label));
  await userEvent.click(await screen.findByRole("option", { name: option }));
}

/** The labels a Select offers. Closes it again. */
export async function optionsOf(label: string): Promise<(string | null)[]> {
  await userEvent.click(selectTrigger(label));
  const labels = (await screen.findAllByRole("option")).map((option) => option.textContent);
  await userEvent.keyboard("{Escape}");
  return labels;
}
