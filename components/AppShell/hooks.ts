import { useId, useState } from "react";

/** Whether the small-screen navigation is open. On large screens the styles always show it. */
export function useNavigationToggle(): { id: string; isOpen: boolean; toggle: () => void; close: () => void } {
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  return { id, isOpen, toggle: () => setOpen((open) => !open), close: () => setOpen(false) };
}
