import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { NewOperationScreen } from "./components/NewOperationScreen";

// The ledger boundary renders this page only once the ledger has loaded, so Next cannot validate it as instant.
export const instant = false;

export const metadata: Metadata = { title: "Nueva operación" };

export default async function NewOperationPage() {
  await auth.protect();
  return <NewOperationScreen />;
}
