import type { RouterOutputs } from "@/lib/trpc/client";

export type WalletOverview = RouterOutputs["wallet"]["overview"];
export type WalletAccount = WalletOverview["accounts"][number];
export type CurrencySpending = WalletOverview["spending"][number];
export type CategorySpending = CurrencySpending["categories"][number];
export type WalletMovement = RouterOutputs["wallet"]["movements"]["items"][number];
