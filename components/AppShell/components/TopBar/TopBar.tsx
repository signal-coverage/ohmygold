"use client";

import { UserButton } from "@clerk/nextjs";
import { Suspense } from "react";
import { LedgerSwitcher } from "@/components/LedgerSwitcher";
import { NavBar } from "../NavBar";
import { BAR, BRAND, END, START } from "./styles";

export function TopBar() {
  return (
    <header className={BAR}>
      <div className={START}>
        <span className={BRAND}>OhMyGold</span>
        <LedgerSwitcher />
      </div>
      {/* The navigation reads the URL, which Cache Components only allows under Suspense. */}
      <Suspense>
        <NavBar />
      </Suspense>
      <div className={END}>
        <UserButton />
      </div>
    </header>
  );
}
