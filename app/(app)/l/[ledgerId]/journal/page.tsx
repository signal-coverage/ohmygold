import type { Metadata } from "next";
import { JournalScreen } from "./components/JournalScreen";

export const metadata: Metadata = { title: "Journal" };

export default function JournalPage() {
  return <JournalScreen />;
}
