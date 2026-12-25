import type { WalletAccount } from "@/lib/wallet/types";

export interface OpeningBalanceFormProps {
  account: WalletAccount;
  onDone: () => void;
}

export interface OpeningValues {
  amount: string;
}

export interface OpeningFigures {
  amount: string;
}
