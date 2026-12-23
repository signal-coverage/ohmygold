import { formSchema } from "@/lib/forms/checker";
import type { ReplaceValues } from "./types";

export function replaceSchema(ledgerName: string) {
  return formSchema<ReplaceValues, ReplaceValues>((values, check) => {
    if (values.name.trim() !== ledgerName.trim()) check.fail("name", `Escriba "${ledgerName}", exactamente como está escrito.`);
    return values;
  });
}
