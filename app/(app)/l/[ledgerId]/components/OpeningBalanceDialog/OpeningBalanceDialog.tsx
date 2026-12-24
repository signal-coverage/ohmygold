"use client";

import { Modal } from "@/components/ui/Modal";
import { OpeningBalanceForm } from "./components/OpeningBalanceForm";
import type { OpeningBalanceDialogProps } from "./types";

/** How much an account held before anything recorded here. */
export function OpeningBalanceDialog({ account, onClose }: OpeningBalanceDialogProps) {
  return (
    <Modal title={account === undefined ? "Saldo inicial" : `Saldo inicial de ${account.name}`} isOpen={account !== undefined} onClose={onClose}>
      {account !== undefined && <OpeningBalanceForm account={account} onDone={onClose} />}
    </Modal>
  );
}
