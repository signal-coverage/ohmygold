import type { Metadata } from "next";
import { AuditScreen } from "./components/AuditScreen";

export const metadata: Metadata = { title: "Audit" };

export default function AuditPage() {
  return <AuditScreen />;
}
