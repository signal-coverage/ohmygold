import type { WalletAccount } from "@/lib/wallet/types";

export interface OpeningBalanceFormProps {
  account: WalletAccount;
  onDone: () => void;
}

export interface OpeningValues {
  amount: string;
  /** What each unit cost; asked only of an account in another currency. */
  rate: string;
}

export interface OpeningFigures {
  amount: string;
  rate?: string;
}
