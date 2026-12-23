"use client";

import { TextLink } from "@/components/TextLink";
import { Button } from "@/components/ui/Button";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { addRatePath } from "@/lib/ledger/routes";
import { ITEM } from "./styles";
import type { UnvaluedItemProps } from "./types";
import { reasonText } from "./utils";

export function UnvaluedItem({ line, name, into }: UnvaluedItemProps) {
  const { ledgerId, ledger, readOnlyReason } = useCurrentLedger();
  const quotes = [...new Set(into)].filter((quote) => quote !== line.currency);
  return (
    <li className={ITEM}>
      <span>{`${name}: ${reasonText(line, quotes, ledger.timezone)}`}</span>
      {quotes.map((quote) => {
        const label = `Add ${line.currency}/${quote} rate`;
        return readOnlyReason === undefined ? (
          <TextLink key={quote} href={addRatePath(ledgerId, { base: line.currency, quote, at: line.at })}>
            {label}
          </TextLink>
        ) : (
          <Button key={quote} size="sm" variant="ghost" disabledReason={readOnlyReason}>
            {label}
          </Button>
        );
      })}
    </li>
  );
}
