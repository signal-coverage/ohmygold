"use client";

import { Modal as HeroModal } from "@heroui/react";
import { useInitialFocus } from "./hooks";
import type { ModalContentProps } from "./types";

/** Mounted only while the dialog is open, so its focus effect runs once per opening. */
export function ModalContent({ title, children, footer }: ModalContentProps) {
  const { bodyRef, footerRef } = useInitialFocus();
  return (
    <>
      <HeroModal.CloseTrigger aria-label="Cerrar" />
      <HeroModal.Header>
        <HeroModal.Heading>{title}</HeroModal.Heading>
      </HeroModal.Header>
      <HeroModal.Body ref={bodyRef}>{children}</HeroModal.Body>
      {footer !== undefined && <HeroModal.Footer ref={footerRef}>{footer}</HeroModal.Footer>}
    </>
  );
}
