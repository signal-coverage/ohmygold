import { DownloadButton } from "@/components/DownloadButton";
import { Card } from "@/components/ui/Card";

export function TemplateCard() {
  return (
    <Card
      title="Template"
      description="An empty workbook in the format of an export, with example rows and an Instructions sheet. Fill it in to bring in books kept elsewhere. Delete the example rows first: a file that still has them is refused."
    >
      <DownloadButton path="/api/workbook/template">Download the template</DownloadButton>
    </Card>
  );
}
