import { accountLabel } from "@/lib/accounts/options";
import type { Account } from "@/lib/accounts/types";
import type { Scaled } from "@/lib/forms/checker";
import type { Finding } from "@/lib/integrity/findings";
import type { FindingRow } from "./types";

export function findingRows(findings: readonly Finding[], accounts: readonly Account[], currencies: readonly Scaled[]): FindingRow[] {
  return findings.map((finding, index) => {
    const account = accounts.find((a) => a.id === finding.accountId);
    return {
      key: String(index),
      finding,
      account: account === undefined ? (finding.accountId ?? "Ninguna") : accountLabel(account, accounts),
      currency: currencies.find((c) => c.code === account?.currency),
    };
  });
}
