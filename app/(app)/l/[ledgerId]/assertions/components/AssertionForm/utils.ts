import type { Account } from "@/lib/accounts/types";
import { wallClock } from "@/lib/format";
import { formSchema, type Scaled } from "@/lib/forms/checker";
import type { Assertion, AssertionValues } from "./types";

export function assertionSchema(accounts: readonly Account[], currencies: readonly Scaled[]) {
  const ids = accounts.map((a) => a.id);
  return formSchema<AssertionValues, Assertion>((values, check) => {
    const accountId = check.choice("accountId", values.accountId, ids, "Elija una cuenta.");
    const currency = currencyOf(accountId, accounts, currencies);
    const nativeAmount = currency === undefined ? "" : check.signedAmount("balance", values.balance, currency);
    const asOf = check.instant("at", values.at);
    if (Date.parse(asOf) > Date.parse(wallClock())) check.fail("at", "Elija un momento que ya haya pasado.");
    const evidenceRef = values.evidence.trim() === "" ? undefined : check.text("evidence", values.evidence, "");
    return { accountId, asOf, nativeAmount, ...(evidenceRef !== undefined && { evidenceRef }) };
  });
}

export function currencyOf(accountId: string | null, accounts: readonly Account[], currencies: readonly Scaled[]): Scaled | undefined {
  const code = accounts.find((a) => a.id === accountId)?.currency;
  return currencies.find((c) => c.code === code);
}
