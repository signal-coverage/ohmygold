"use client";

import { UserButton } from "@clerk/nextjs";
import { MenuIcon } from "@/components/icons";
import { LedgerSwitcher } from "@/components/LedgerSwitcher";
import { Button } from "@/components/ui/Button";
import { BAR, BRAND, MENU, MENU_ICON, SPACER } from "./styles";
import type { TopBarProps } from "./types";

export function TopBar({ navigation }: TopBarProps) {
  return (
    <header className={BAR}>
      {navigation !== undefined && (
        <div className={MENU}>
          <Button variant="ghost" isIconOnly ariaLabel="Navegación" ariaExpanded={navigation.isOpen} ariaControls={navigation.id} onPress={navigation.toggle}>
            <MenuIcon aria-hidden="true" className={MENU_ICON} />
          </Button>
        </div>
      )}
      <span className={BRAND}>OhMyGold</span>
      <LedgerSwitcher />
      <div className={SPACER} />
      <UserButton />
    </header>
  );
}
