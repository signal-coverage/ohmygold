"use client";

import { Modal } from "@/components/ui/Modal";
import { titleOf } from "../JournalScreen/utils";
import { ReverseForm } from "./components/ReverseForm";
import type { ReverseDialogProps } from "./types";

export function ReverseDialog({ item, onClose }: ReverseDialogProps) {
  return (
    <Modal title={item === undefined ? "Anular" : `Anular ${titleOf(item)}`} isOpen={item !== undefined} onClose={onClose}>
      {item !== undefined && <ReverseForm item={item} onDone={onClose} />}
    </Modal>
  );
}
