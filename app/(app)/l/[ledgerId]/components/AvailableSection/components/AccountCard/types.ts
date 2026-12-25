import type { WalletAccount } from "@/lib/wallet/types";

export interface AccountCardProps {
  account: WalletAccount;
  onOpeningBalance: (account: WalletAccount) => void;
}
