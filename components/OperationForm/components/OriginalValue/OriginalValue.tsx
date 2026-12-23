"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { Button } from "@/components/ui/Button";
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
        Originally valued at <LedgerAmount value={value} currency={book.functional.code} /> (taken from the books). Enter a value only if you want to state it; otherwise the table rate is used.
      </p>
      <Button variant="ghost" size="sm" onPress={() => form.setField("executed", value)}>
        Use the original value
      </Button>
    </div>
  );
}
