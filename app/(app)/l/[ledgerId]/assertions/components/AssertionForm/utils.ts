import type { Account } from "@/lib/accounts/types";
import { formSchema, type Scaled } from "@/lib/forms/checker";
import type { Assertion, AssertionValues } from "./types";

export function assertionSchema(accounts: readonly Account[], currencies: readonly Scaled[], timezone: string) {
  const ids = accounts.map((a) => a.id);
  return formSchema<AssertionValues, Assertion>((values, check) => {
    const accountId = check.choice("accountId", values.accountId, ids, "Choose an account.");
    const currency = currencyOf(accountId, accounts, currencies);
    const nativeAmount = currency === undefined ? "" : check.signedAmount("balance", values.balance, currency);
    const asOf = check.instant("at", values.at, timezone);
    if (Date.parse(asOf) > Date.now()) check.fail("at", "Choose a moment that has already passed.");
    const evidenceRef = values.evidence.trim() === "" ? undefined : check.text("evidence", values.evidence, "");
    return { accountId, asOf, nativeAmount, ...(evidenceRef !== undefined && { evidenceRef }) };
  });
}

export function currencyOf(accountId: string | null, accounts: readonly Account[], currencies: readonly Scaled[]): Scaled | undefined {
  const code = accounts.find((a) => a.id === accountId)?.currency;
  return currencies.find((c) => c.code === code);
}
