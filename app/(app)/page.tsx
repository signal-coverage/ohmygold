import { auth } from "@clerk/nextjs/server";
import { HomeRedirect } from "./components/HomeRedirect";

export default async function HomePage() {
  await auth.protect();
  return <HomeRedirect />;
}
