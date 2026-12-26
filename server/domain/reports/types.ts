import type { AccountKind, Account } from "@/server/domain/ledger/types";

/** What a report needs to know about an account. The application layer's `AccountInfo` is structurally compatible. */
export interface ReportAccount {
  id: string;
  name: string;
  kind: AccountKind;
  /** Currency code; required for ASSET and LIABILITY. */
  currency?: string;
  status: Account["status"];
  isSystem: boolean;
  subtype: string;
  parentId?: string;
  systemKey?: string;
}

export const KIND_ORDER: Record<AccountKind, number> = { ASSET: 0, LIABILITY: 1, EQUITY: 2, INCOME: 3, EXPENSE: 4 };

export const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
