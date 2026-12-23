import type { Outcome } from "../../types";

/** What happened, with `name` being the ledger that was to be replaced. */
export function resultText(outcome: Outcome, name: string): { title: string; text: string } {
  switch (outcome) {
    case "imported":
      return { title: "The file was imported", text: "The new ledger is ready." };
    case "replaced":
      return { title: `${name} was replaced`, text: `The new ledger is ready. ${name} is archived: it can still be read, but not changed.` };
    case "not-replaced":
      return {
        title: `${name} was not replaced`,
        text: `The file was imported, but ${name} changed after the file was checked, so it was not archived. Both ledgers are active. Compare them, and archive the one you do not want from its Settings.`,
      };
  }
}
