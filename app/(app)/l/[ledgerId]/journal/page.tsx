import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { JournalScreen } from "./components/JournalScreen";

// The ledger boundary renders this page only once the ledger has loaded, so Next cannot validate it as instant.
export const instant = false;

export const metadata: Metadata = { title: "Movimientos" };

export default async function JournalPage() {
  await auth.protect();
  return <JournalScreen />;
}
