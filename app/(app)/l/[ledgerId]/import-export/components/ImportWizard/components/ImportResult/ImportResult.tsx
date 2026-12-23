"use client";

import { TextLink } from "@/components/TextLink";
import { Button } from "@/components/ui/Button";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ledgerPath } from "@/lib/ledger/routes";
import { StageTitle } from "../StageTitle";
import { ACTIONS } from "./styles";
import type { ImportResultProps } from "./types";
import { resultText } from "./utils";

export function ImportResult({ outcome, ledgerId, onRestart }: ImportResultProps) {
  const { title, text } = resultText(outcome, useCurrentLedger().ledger.name);
  return (
    <>
      <StageTitle>{title}</StageTitle>
      <p>{text}</p>
      <div className={ACTIONS}>
        <TextLink href={ledgerPath(ledgerId)}>Abrir el libro nuevo</TextLink>
        <Button variant="ghost" onPress={onRestart}>
          Importar otro archivo
        </Button>
      </div>
    </>
  );
}
