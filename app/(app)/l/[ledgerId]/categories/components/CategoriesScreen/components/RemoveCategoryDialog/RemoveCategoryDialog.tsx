"use client";

import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { MovementsLink } from "../MovementsLink";
import { RemoveCategoryForm } from "./components/RemoveCategoryForm";
import { IN_USE } from "./styles";
import type { RemoveCategoryDialogProps } from "./types";
import { inUseText } from "./utils";

/** Asks before deleting a category, or says why one with movements cannot be. */
export function RemoveCategoryDialog({ category, onClose }: RemoveCategoryDialogProps) {
  const isInUse = category !== undefined && category.movements > 0;
  return (
    <Modal
      title={category === undefined ? "Eliminar categoría" : `Eliminar ${category.name}`}
      isOpen={category !== undefined}
      onClose={onClose}
      footer={
        isInUse ? (
          <Button variant="ghost" onPress={onClose}>
            Entendido
          </Button>
        ) : undefined
      }
    >
      {category !== undefined &&
        (isInUse ? (
          <div className={IN_USE}>
            <p>{inUseText(category)}</p>
            <MovementsLink category={category} />
          </div>
        ) : (
          <RemoveCategoryForm category={category} onDone={onClose} />
        ))}
    </Modal>
  );
}
