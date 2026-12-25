import type { WalletMovement } from "@/lib/wallet/types";

export interface MovementRowProps {
  movement: WalletMovement;
  onRemove: (movement: WalletMovement) => void;
}
