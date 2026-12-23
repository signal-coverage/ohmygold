import type { Metadata } from "next";
import { AssertionsScreen } from "./components/AssertionsScreen";

export const metadata: Metadata = { title: "Balance assertions" };

export default function AssertionsPage() {
  return <AssertionsScreen />;
}
