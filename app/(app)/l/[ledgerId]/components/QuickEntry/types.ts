import type { ReactNode } from "react";
import type { QueryStateProps } from "@/components/QueryState";
import type { Account } from "@/lib/accounts/types";
import type { Scaled } from "@/lib/forms/checker";
import type { FormState } from "@/lib/forms/useForm";
import type { WalletMovement } from "@/lib/wallet/types";
import type { CategoryType } from "@/server/application/categories/consts";
import type { CategoryListItem } from "@/server/application/use-cases/list-categories";
import type { WalletMovementInput } from "@/server/application/use-cases/record-wallet-movement";

export interface ReceivedInput {
  /** As typed, in the currency that leaves. */
  amount: string;
  /** As typed: what one unit of the foreign currency is worth in the functional one. */
  rate: string;
  fromIsFunctional: boolean;
  /** The decimals of the currency that arrives. */
  scale: number;
}

/** One per type of category: the last two are the ways of moving between own accounts, both of kind `MOVE`. */
export type QuickEntryTab = CategoryType;
export type MoveTab = Extract<QuickEntryTab, "TRANSFER" | "CONVERSION">;

/** The draft. The tabs share it: each one shows and sends only its own fields. */
export interface QuickEntryValues {
  /** Paid with, received in, or moved from. */
  accountId: string | null;
  toAccountId: string | null;
  categoryId: string | null;
  amount: string;
  rate: string;
  /** What arrives in a move between currencies. Null while it is worked out from the rate. */
  received: string | null;
  /** The day the person picked, `YYYY-MM-DD`, empty once deleted. Null while it is today, or the movement's own day in an edit. */
  date: string | null;
  note: string;
  /** The currency the server had no rate for, so an income in it asks for one. */
  rateAskedFor: string | null;
}

/** What the panel knows of the ledger. */
export interface Book {
  accounts: readonly Account[];
  /** Every type together. */
  categories: readonly CategoryListItem[];
  currencies: readonly Scaled[];
  functional: string;
}

/** The two currencies of a move that changes currency. */
export interface Exchange {
  from: Scaled;
  to: Scaled;
  foreign: string;
}

type WithoutRequestFields<Movement> = Movement extends unknown ? Omit<Movement, "idempotencyKey" | "at" | "replaces"> : never;
/** What the person said of the movement. A type only: the schema itself reaches server code. */
export type MovementBody = WithoutRequestFields<Exclude<WalletMovementInput, { kind: "OPENING" }>>;

export interface QuickEntryCommand {
  /** The day the person picked; absent while it is untouched. */
  date?: string;
  movement: MovementBody;
}

export interface QuickEntryState {
  form: FormState<QuickEntryValues>;
  tab: QuickEntryTab;
  setTab: (tab: QuickEntryTab) => void;
  /** The movement being edited: saving replaces it. */
  editing?: WalletMovement;
  /** Fills the panel with a movement. Does nothing for one the panel cannot hold (no `draft`), nor while a save is in flight. */
  startEdit: (movement: WalletMovement) => void;
  /** Does nothing while a save is in flight. */
  cancelEdit: () => void;
  /** An annulled movement has nothing left to replace: leaves its edit, if that is the one under way. */
  forgetRemoved: (operationId: string) => void;
}

export interface QuickEntryContextValue extends QuickEntryState {
  book: Book;
  accounts: QueryStateProps<readonly Account[]>["query"];
  categories: QueryStateProps<readonly CategoryListItem[]>["query"];
  /** How many edits have been started: the panel shows itself at each. */
  editStarts: number;
  /** Whether what was saved last looks like a movement already there. */
  isDuplicate: boolean;
}

export interface QuickEntryProviderProps {
  children: ReactNode;
}
