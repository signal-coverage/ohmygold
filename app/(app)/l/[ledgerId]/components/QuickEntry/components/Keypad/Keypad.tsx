"use client";

import { BackspaceIcon } from "@/components/icons";
import { Button } from "@/components/ui/Button";
import { KEYS } from "./consts";
import { ICON, PAD } from "./styles";
import type { KeypadProps } from "./types";

/** Types the amount without a keyboard. */
export function Keypad({ onKey }: KeypadProps) {
  return (
    <div role="group" aria-label="Teclado del importe" className={PAD}>
      {KEYS.map((key) => (
        <Button key={key} variant="secondary" isFullWidth ariaLabel={key === "back" ? "Borrar" : undefined} onPress={() => onKey(key)}>
          {key === "back" ? <BackspaceIcon className={ICON} aria-hidden="true" /> : key}
        </Button>
      ))}
    </div>
  );
}
