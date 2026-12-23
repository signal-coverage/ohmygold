import type { Metadata } from "next";
import { ImportExportScreen } from "./components/ImportExportScreen";

export const metadata: Metadata = { title: "Import and export" };

export default function ImportExportPage() {
  return <ImportExportScreen />;
}
