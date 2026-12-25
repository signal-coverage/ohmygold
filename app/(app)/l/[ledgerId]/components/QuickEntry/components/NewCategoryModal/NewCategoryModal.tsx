"use client";

import { CategoryForm } from "@/components/CategoryForm";
import { Modal } from "@/components/ui/Modal";
import type { NewCategoryModalProps } from "./types";

/** The category form in a dialog. It must not be rendered inside another form: submit events bubble through portals. */
export function NewCategoryModal({ type, isOpen, onSaved, onClose }: NewCategoryModalProps) {
  return (
    <Modal title="Nueva categoría" isOpen={isOpen} onClose={onClose}>
      <CategoryForm type={type} onSaved={onSaved} onCancel={onClose} />
    </Modal>
  );
}
