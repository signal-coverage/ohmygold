"use client";

import { QueryState } from "@/components/QueryState";
import { Modal } from "@/components/ui/Modal";
import { CorrectForm } from "./components/CorrectForm";
import type { CorrectDialogProps } from "./types";

export function CorrectDialog({ item, accounts, onClose }: CorrectDialogProps) {
  return (
    <Modal title={item === undefined ? "Correct" : `Correct ${item.description}`} isOpen={item !== undefined} onClose={onClose} size="lg">
      {item !== undefined && (
        <QueryState query={accounts} loadingLabel="Loading accounts" errorTitle="The accounts could not be loaded">
          {(list) => <CorrectForm item={item} accounts={list} onDone={onClose} />}
        </QueryState>
      )}
    </Modal>
  );
}
