import type { WalletMovement } from "@/lib/wallet/types";

export interface RemoveFormProps {
  movement: WalletMovement;
  onDone: () => void;
}
