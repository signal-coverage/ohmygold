"use client";

import { Modal } from "@/components/ui/Modal";
import { RemoveForm } from "./components/RemoveForm";
import type { RemoveDialogProps } from "./types";

/** Asks before annulling a movement. */
export function RemoveDialog({ movement, onClose }: RemoveDialogProps) {
  return (
    <Modal title={movement === undefined ? "Anular" : `Anular ${movement.description}`} isOpen={movement !== undefined} onClose={onClose}>
      {movement !== undefined && <RemoveForm movement={movement} onDone={onClose} />}
    </Modal>
  );
}
