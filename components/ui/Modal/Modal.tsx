"use client";

import { Modal as HeroModal } from "@heroui/react";
import { ModalContent } from "./components/ModalContent";
import type { ModalProps } from "./types";

export function Modal({ title, children, isOpen, onClose, footer, size = "md" }: ModalProps) {
  return (
    <HeroModal.Backdrop isOpen={isOpen} onOpenChange={(open) => !open && onClose()}>
      <HeroModal.Container size={size}>
        <HeroModal.Dialog>
          <ModalContent title={title} footer={footer}>
            {children}
          </ModalContent>
        </HeroModal.Dialog>
      </HeroModal.Container>
    </HeroModal.Backdrop>
  );
}
