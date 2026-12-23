import { formSchema } from "@/lib/forms/checker";
import type { ArchiveValues } from "./types";

export function archiveSchema(ledgerName: string) {
  return formSchema<ArchiveValues, ArchiveValues>((values, check) => {
    if (values.name.trim() !== ledgerName.trim()) check.fail("name", `Escriba "${ledgerName}", exactamente como está escrito.`);
    return values;
  });
}
