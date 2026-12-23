"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { Button } from "@/components/ui/Button";
import { toInputText } from "@/lib/format";
import { NOTE, TEXT } from "./styles";
import type { OriginalValueProps } from "./types";

/**
 * What the books valued the original at. It is only offered: the journal does not tell a value somebody stated from one
 * taken from the rate table, and that one is wrong for other amounts.
 */
export function OriginalValue({ form, book, value }: OriginalValueProps) {
  return (
    <div className={NOTE}>
      <p className={TEXT}>
        Valuada originalmente en <LedgerAmount value={value} currency={book.functional.code} /> (según la contabilidad). Ingrese un valor solo si quiere indicarlo; si no, se usa el tipo de cambio de la tabla.
      </p>
      <Button variant="ghost" size="sm" onPress={() => form.setField("executed", toInputText(value))}>
        Usar el valor original
      </Button>
    </div>
  );
}
