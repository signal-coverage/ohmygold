"use client";

import { QueryState } from "@/components/QueryState";
import { Modal } from "@/components/ui/Modal";
import { titleOf } from "../JournalScreen/utils";
import { CorrectForm } from "./components/CorrectForm";
import type { CorrectDialogProps } from "./types";

export function CorrectDialog({ item, accounts, categories, onClose }: CorrectDialogProps) {
  return (
    <Modal title={item === undefined ? "Corregir" : `Corregir ${titleOf(item)}`} isOpen={item !== undefined} onClose={onClose} size="lg">
      {item !== undefined && (
        <QueryState query={accounts} loadingLabel="Cargando cuentas" errorTitle="No se pudieron cargar las cuentas">
          {(list) => (
            <QueryState query={categories} loadingLabel="Cargando categorías" errorTitle="No se pudieron cargar las categorías">
              {(filed) => <CorrectForm item={item} accounts={list} categories={filed} onDone={onClose} />}
            </QueryState>
          )}
        </QueryState>
      )}
    </Modal>
  );
}
