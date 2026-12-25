import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { PreferencesScreen } from "./components/PreferencesScreen";

// The ledger boundary renders this page only once the ledger has loaded, so Next cannot validate it as instant.
export const instant = false;

export const metadata: Metadata = { title: "Ajustes" };

export default async function PreferencesPage() {
  await auth.protect();
  return <PreferencesScreen />;
}
