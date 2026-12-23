import type { Account } from "@/lib/accounts/types";
import type { RouterInputs } from "@/lib/trpc/client";
import type { KIND_OPTIONS } from "./consts";

export interface AccountFormProps {
  /** The ledger's accounts, to choose a parent from. */
  accounts: readonly Account[];
  /** Created, or given up. */
  onDone: () => void;
}

export type CreatableKind = (typeof KIND_OPTIONS)[number]["value"];

export interface AccountValues {
  kind: CreatableKind;
  name: string;
  subtype: string | null;
  currency: string | null;
  parentId: string;
  openedAt: string;
}

export type NewAccount = Omit<RouterInputs["account"]["create"], "ledgerId" | "accountId">;
