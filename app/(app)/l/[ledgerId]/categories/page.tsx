import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { CategoriesScreen } from "./components/CategoriesScreen";

// The ledger boundary renders this page only once the ledger has loaded, so Next cannot validate it as instant.
export const instant = false;

export const metadata: Metadata = { title: "Categorías" };

export default async function CategoriesPage() {
  await auth.protect();
  return <CategoriesScreen />;
}
