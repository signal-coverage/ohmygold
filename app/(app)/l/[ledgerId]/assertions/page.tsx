import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { AssertionsScreen } from "./components/AssertionsScreen";

// The ledger boundary renders this page only once the ledger has loaded, so Next cannot validate it as instant.
export const instant = false;

export const metadata: Metadata = { title: "Saldos declarados" };

export default async function AssertionsPage() {
  await auth.protect();
  return <AssertionsScreen />;
}
