"use client";

import { Tabs as HeroTabs } from "@heroui/react";
import type { TabsProps } from "./types";

export function Tabs({ label, items, selected, onChange }: TabsProps) {
  return (
    <HeroTabs selectedKey={selected} onSelectionChange={(key) => onChange?.(String(key))}>
      <HeroTabs.ListContainer>
        <HeroTabs.List aria-label={label}>
          {items.map((item) => (
            <HeroTabs.Tab key={item.id} id={item.id}>
              {item.label}
              <HeroTabs.Indicator />
            </HeroTabs.Tab>
          ))}
        </HeroTabs.List>
      </HeroTabs.ListContainer>
      {items.map((item) => (
        <HeroTabs.Panel key={item.id} id={item.id}>
          {item.content}
        </HeroTabs.Panel>
      ))}
    </HeroTabs>
  );
}
