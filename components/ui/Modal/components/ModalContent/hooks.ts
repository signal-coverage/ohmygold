import { useEffect, useRef, type RefObject } from "react";
import { firstControl } from "./utils";

/**
 * Focuses the first control of the body, else of the footer, when the dialog opens. React Aria would otherwise focus
 * the dialog itself, and only does so when nothing inside has focus yet.
 */
export function useInitialFocus(): { bodyRef: RefObject<HTMLDivElement | null>; footerRef: RefObject<HTMLDivElement | null> } {
  const bodyRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    firstControl(bodyRef.current, footerRef.current)?.focus();
  }, []);
  return { bodyRef, footerRef };
}
