"use client";

import { KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { useMemo, useSyncExternalStore } from "react";
import { cardCoordinates } from "./collision";
import { DEFAULT_LAYOUT, DRAG_DISTANCE } from "./consts";
import type { HomeLayout, Layout } from "./types";
import { moveSection, parseLayout, storageKey } from "./utils";

const listeners = new Set<() => void>();
/** What the browser refused to keep, so the arrangement still changes where storage is blocked or full. */
const unsaved = new Map<string, string>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function read(key: string): string | null {
  try {
    return unsaved.get(key) ?? window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
    unsaved.delete(key);
  } catch {
    unsaved.set(key, value);
  }
  listeners.forEach((listener) => listener());
}

/**
 * The user's arrangement of the home, kept in this browser. The server, and whoever is not known yet, see the default,
 * and nothing is written for them.
 */
export function useHomeLayout(userId: string | null | undefined): HomeLayout {
  const key = userId ? storageKey(userId) : null;
  const stored = useSyncExternalStore(
    subscribe,
    () => (key === null ? null : read(key)),
    () => null,
  );
  const layout = useMemo(() => parseLayout(stored), [stored]);
  const keep = (next: Layout) => {
    if (key !== null) write(key, JSON.stringify(next));
  };
  return {
    layout,
    move: (active, over) => keep(moveSection(layout, active, over)),
    reset: () => keep(DEFAULT_LAYOUT),
    isDefault: JSON.stringify(layout) === JSON.stringify(DEFAULT_LAYOUT),
  };
}

export function useDragSensors(layout: Layout) {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: DRAG_DISTANCE } }),
    useSensor(KeyboardSensor, { coordinateGetter: cardCoordinates(layout) }),
  );
}
