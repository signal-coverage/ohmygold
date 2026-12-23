import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { AccountsScreen } from "./components/AccountsScreen";

// The ledger boundary renders this page only once the ledger has loaded, so Next cannot validate it as instant.
export const instant = false;

export const metadata: Metadata = { title: "Cuentas" };

export default async function AccountsPage() {
  await auth.protect();
  return <AccountsScreen />;
}
