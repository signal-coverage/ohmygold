import type { WalletAccount } from "@/lib/wallet/types";

export interface OpeningBalanceDialogProps {
  /** The account whose opening balance is being set; the dialog is closed while undefined. */
  account?: WalletAccount;
  onClose: () => void;
}
