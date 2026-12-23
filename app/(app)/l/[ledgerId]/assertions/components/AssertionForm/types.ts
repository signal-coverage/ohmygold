import type { Account } from "@/lib/accounts/types";
import type { LocalDateTime } from "@/lib/format";
import type { RouterInputs } from "@/lib/trpc/client";

export interface AssertionFormProps {
  accounts: readonly Account[];
}

export interface AssertionValues {
  accountId: string | null;
  at: LocalDateTime;
  balance: string;
  evidence: string;
}

export type Assertion = Omit<RouterInputs["operation"]["assert"], "ledgerId">;
