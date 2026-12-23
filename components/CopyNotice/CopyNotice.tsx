import { Alert } from "@/components/ui/Alert";

/** What a workbook can and cannot be trusted for (spec section 12). On every page that hands one out or takes one in. */
export function CopyNotice() {
  return (
    <Alert tone="info" title="Un archivo de Excel es una copia, no un respaldo">
      Al importarlo siempre se crea un libro nuevo, con identificadores nuevos y su propio registro de auditoría. Nunca restaura uno existente. Los totales del archivo y su suma de verificación detectan daños, no autenticidad: cualquiera puede editar un archivo de Excel y hacer que cuadre.
    </Alert>
  );
}
