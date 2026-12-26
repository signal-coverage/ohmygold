import { formSchema } from "@/lib/forms/checker";
import type { LedgerValues } from "./types";

export const ledgerSchema = formSchema<LedgerValues, { name: string }>((values, check) => ({
  name: check.text("name", values.name, "Ingrese un nombre.", 120),
}));
