import type { WalletMovement } from "@/lib/wallet/types";

export interface RemoveDialogProps {
  /** The movement to annul; the dialog is closed while undefined. */
  movement?: WalletMovement;
  onClose: () => void;
}
