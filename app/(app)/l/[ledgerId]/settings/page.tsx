import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { SettingsScreen } from "./components/SettingsScreen";

// The ledger boundary renders this page only once the ledger has loaded, so Next cannot validate it as instant.
export const instant = false;

export const metadata: Metadata = { title: "Configuración" };

export default async function SettingsPage() {
  await auth.protect();
  return <SettingsScreen />;
}
