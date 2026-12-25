import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { ReportsScreen } from "./components/ReportsScreen";

// The ledger boundary renders this page only once the ledger has loaded, so Next cannot validate it as instant.
export const instant = false;

export const metadata: Metadata = { title: "Reportes" };

export default async function ReportsPage() {
  await auth.protect();
  return <ReportsScreen />;
}
