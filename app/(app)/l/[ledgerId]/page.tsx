import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { HomeScreen } from "./components/HomeScreen";

// The ledger boundary renders this page only once the ledger has loaded, so Next cannot validate it as instant.
export const instant = false;

export const metadata: Metadata = { title: "Inicio" };

export default async function HomePage() {
  await auth.protect();
  return <HomeScreen />;
}
