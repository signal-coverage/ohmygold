import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { AuditScreen } from "./components/AuditScreen";

// The ledger boundary renders this page only once the ledger has loaded, so Next cannot validate it as instant.
export const instant = false;

export const metadata: Metadata = { title: "Auditoría" };

export default async function AuditPage() {
  await auth.protect();
  return <AuditScreen />;
}
