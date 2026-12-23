"use client";

import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { ownerOnlyReason } from "@/lib/ledger/access";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useDialog } from "@/lib/ui/dialog";
import { ArchiveForm } from "./components/ArchiveForm";
import { NOTE } from "./styles";

export function ArchiveSection() {
  const current = useCurrentLedger();
  const dialog = useDialog<true>();
  const reason = ownerOnlyReason(current, "archivar un libro");
  return (
    <>
      <Button variant="danger" disabledReason={reason} onPress={() => dialog.open(true)}>
        Archivar este libro
      </Button>
      {current.canWrite && reason !== undefined && <p className={NOTE}>{reason}</p>}
      <Modal title={`Archivar ${current.ledger.name}`} isOpen={dialog.subject !== undefined} onClose={dialog.close}>
        <ArchiveForm onDone={dialog.close} />
      </Modal>
    </>
  );
}
