"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { ACCOUNTS, FIGURES, NAME } from "./styles";
import type { BelowZeroDialogProps } from "./types";

/** Asks before recording what would leave money below zero. It needs a ledger above it only while it is open. */
export function BelowZeroDialog({ belowZero }: BelowZeroDialogProps) {
  return (
    <Modal
      title="El saldo quedaría en negativo"
      isOpen={belowZero !== undefined}
      onClose={() => belowZero?.cancel()}
      footer={
        <>
          <Button variant="ghost" onPress={belowZero?.cancel}>
            Cancelar
          </Button>
          <Button onPress={() => void belowZero?.confirm()}>Registrar igual</Button>
        </>
      }
    >
      <ul className={ACCOUNTS}>
        {belowZero?.accounts.map((account) => (
          <li key={account.accountId}>
            <p className={NAME}>{account.name}</p>
            <dl className={FIGURES}>
              <dt>Saldo actual</dt>
              <dd>
                <LedgerAmount value={account.current} currency={account.currency} />
              </dd>
              <dt>Saldo resultante</dt>
              <dd>
                <LedgerAmount value={account.resulting} currency={account.currency} />
              </dd>
            </dl>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
