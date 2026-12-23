import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { DashboardScreen } from "./components/DashboardScreen";

// The ledger boundary renders this page only once the ledger has loaded, so Next cannot validate it as instant.
export const instant = false;

export const metadata: Metadata = { title: "Panel" };

export default async function DashboardPage() {
  await auth.protect();
  return <DashboardScreen />;
}
