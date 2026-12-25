"use client";

import { QueryState } from "@/components/QueryState";
import { Modal } from "@/components/ui/Modal";
import { titleOf } from "../JournalScreen/utils";
import { CategoryChangeForm } from "./components/CategoryChangeForm";
import type { CategoryDialogProps } from "./types";

export function CategoryDialog({ item, categories, onClose }: CategoryDialogProps) {
  return (
    <Modal title={item === undefined ? "Cambiar categoría" : `Cambiar categoría del movimiento «${titleOf(item)}»`} isOpen={item !== undefined} onClose={onClose}>
      {item !== undefined && (
        <QueryState query={categories} loadingLabel="Cargando categorías" errorTitle="No se pudieron cargar las categorías">
          {(filed) => <CategoryChangeForm item={item} categories={filed} onDone={onClose} />}
        </QueryState>
      )}
    </Modal>
  );
}
