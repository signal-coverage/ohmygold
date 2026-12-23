import { formSchema } from "@/lib/forms/checker";
import type { ReplaceValues } from "./types";

export function replaceSchema(ledgerName: string) {
  return formSchema<ReplaceValues, ReplaceValues>((values, check) => {
    if (values.name.trim() !== ledgerName.trim()) check.fail("name", `Type "${ledgerName}", exactly as it is written.`);
    return values;
  });
}
