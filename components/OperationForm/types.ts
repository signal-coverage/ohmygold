import type { ReactNode } from "react";
import type { z } from "zod";
import type { Account } from "@/lib/accounts/types";
import type { Scaled } from "@/lib/forms/checker";
import type { FormState } from "@/lib/forms/useForm";
import type { LocalDateTime } from "@/lib/format";
import type { postCommandSchema } from "@/server/application/commands";
import type { CategoryListItem } from "@/server/application/use-cases/list-categories";

/** What `operation.post` takes. A type only: the schema itself reaches server code. */
export type PostCommandInput = z.input<typeof postCommandSchema>;
export type OperationType = PostCommandInput["type"];

type WithoutKey<Command> = Command extends unknown ? Omit<Command, "idempotencyKey"> : never;
export type OperationBody = WithoutKey<PostCommandInput>;
/** A type alias, unlike an interface, fits the API's record of unknowns. */
export type OperationCommand = OperationBody & { idempotencyKey: string };

/** What the form's schema makes of its values. */
export interface OperationDraft {
  command: OperationBody;
  /** For the four types that take one. */
  categoryId?: string;
}

/** What a submit comes to: an operation to record, or only another category for the one being corrected. */
export type OperationSubmission = OperationDraft | { relabelTo: string };

/** What travels beside the command: a category is a label on the movement, not part of it. */
export interface OperationExtra {
  categoryId?: string;
}

/** The fields of every type of operation. Each type shows and sends only its own. */
export interface OperationValues {
  at: LocalDateTime;
  description: string;
  /** The account the operation is about; the one money leaves in a transfer or conversion. */
  accountId: string | null;
  toAccountId: string | null;
  /** A category's id, for the four types that take one. */
  categoryId: string | null;
  amount: string;
  toAmount: string;
  /** What a conversion between two foreign currencies was worth in the ledger's own. */
  executed: string;
  costKind: string | null;
  cost: string;
  direction: string | null;
  reason: string;
  /** The currency the override was typed for. Null while the recorded rate is used. */
  overrideBase: string | null;
  overrideRate: string;
  overrideReason: string;
}

/** What the form knows of the ledger. */
export interface Book {
  accounts: readonly Account[];
  /** Every type together. */
  categories: readonly CategoryListItem[];
  currencies: readonly Scaled[];
  functional: Scaled;
  /** The instant of the operation being corrected. */
  originalAt?: string;
  /** What the books valued it at, when that cannot be told from a value stated by hand. */
  originalValue?: string;
}

export interface OperationFormProps {
  type: OperationType;
  accounts: readonly Account[];
  categories: readonly CategoryListItem[];
  /** The operation being corrected; without it the form starts empty. */
  original?: { values: Partial<OperationValues>; effectiveAt: string; bookedValue?: string };
  submitLabel: string;
  /** Reject to keep the form open with the reason. */
  onSubmit: (command: OperationCommand, extra: OperationExtra) => Promise<unknown>;
  /**
   * Called instead of `onSubmit` when another category is all that was changed of the `original`. Nothing else is then
   * checked, the caller's fields included: nothing is recorded anew. Reject to keep the form open with the reason.
   */
  onRelabel?: (categoryId: string) => Promise<unknown>;
  /** `submitLabel` while saving would only relabel. */
  relabelSubmitLabel?: string;
  /** Fields of the caller's, above the operation's own. A function is told whether saving would only relabel. */
  header?: ReactNode | ((isRelabel: boolean) => ReactNode);
  /** Checks the caller's fields on submit; false stops it. */
  validateHeader?: () => boolean;
  actions?: ReactNode;
}

/** What each type's fields get. */
export interface OperationFieldsProps {
  form: FormState<OperationValues>;
  book: Book;
}
