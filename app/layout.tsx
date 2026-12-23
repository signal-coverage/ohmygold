import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { TRPCProvider } from "@/lib/trpc/provider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "OhMyGold", template: "%s | OhMyGold" },
  description: "Personal finance with double-entry accounting rigor.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>
        {/* Clerk reads the session from request headers, which Cache Components only allows under Suspense. */}
        <Suspense>
          <ClerkProvider>
            <TRPCProvider>{children}</TRPCProvider>
          </ClerkProvider>
        </Suspense>
      </body>
    </html>
  );
}
