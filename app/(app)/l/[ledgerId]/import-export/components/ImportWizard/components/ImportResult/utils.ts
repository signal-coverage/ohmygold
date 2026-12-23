import type { Outcome } from "../../types";

/** What happened, with `name` being the ledger that was to be replaced. */
export function resultText(outcome: Outcome, name: string): { title: string; text: string } {
  switch (outcome) {
    case "imported":
      return { title: "Se importó el archivo", text: "El libro nuevo está listo." };
    case "replaced":
      return { title: `Se reemplazó ${name}`, text: `El libro nuevo está listo. ${name} quedó archivado: todavía se puede leer, pero no modificar.` };
    case "not-replaced":
      return {
        title: `No se reemplazó ${name}`,
        text: `El archivo se importó, pero ${name} cambió después de revisar el archivo, así que no se archivó. Los dos libros están activos. Compárelos y archive el que no quiera desde su Configuración.`,
      };
  }
}
