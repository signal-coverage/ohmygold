import type { Metadata } from "next";
import { NewOperationScreen } from "./components/NewOperationScreen";

export const metadata: Metadata = { title: "New operation" };

export default function NewOperationPage() {
  return <NewOperationScreen />;
}
