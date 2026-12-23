import { esMX } from "@clerk/localizations";
import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { LocaleProvider } from "@/components/ui/LocaleProvider";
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
  description: "Finanzas personales con el rigor de la contabilidad por partida doble.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // Browser extensions add attributes to <html> before React loads. This ignores them on this element only.
    <html lang="es" className={`${geistSans.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <body>
        {/* Clerk reads the session from request headers, which Cache Components only allows under Suspense. */}
        <Suspense>
          <ClerkProvider localization={esMX} signInUrl="/sign-in" signUpUrl="/sign-up">
            <LocaleProvider>
              <TRPCProvider>{children}</TRPCProvider>
            </LocaleProvider>
          </ClerkProvider>
        </Suspense>
      </body>
    </html>
  );
}
