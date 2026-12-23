import { DownloadButton } from "@/components/DownloadButton";
import { Card } from "@/components/ui/Card";

export function TemplateCard() {
  return (
    <Card
      title="Plantilla"
      description="Un archivo de Excel vacío con el formato de una exportación, filas de ejemplo y una hoja Instrucciones. Complételo para traer contabilidad llevada en otro lado. Borre primero las filas de ejemplo: un archivo que todavía las tenga se rechaza."
    >
      <DownloadButton path="/api/workbook/template">Descargar la plantilla</DownloadButton>
    </Card>
  );
}
