import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { ImportExportScreen } from "./components/ImportExportScreen";

// The ledger boundary renders this page only once the ledger has loaded, so Next cannot validate it as instant.
export const instant = false;

export const metadata: Metadata = { title: "Importar y exportar" };

export default async function ImportExportPage() {
  await auth.protect();
  return <ImportExportScreen />;
}
