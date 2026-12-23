"use client";

import { DateTimeField } from "@/components/DateTimeField";
import { Form } from "@/components/Form";
import { MoneyField } from "@/components/MoneyField";
import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { accountLabel } from "@/lib/accounts/options";
import { IntegrityResult } from "../IntegrityResult";
import { useAssertionForm } from "./hooks";
import { LAYOUT } from "./styles";
import type { AssertionFormProps } from "./types";

export function AssertionForm({ accounts }: AssertionFormProps) {
  const { form, check, account, currency, options, timezone, readOnlyReason } = useAssertionForm({ accounts });
  const { values, errors, setField } = form;
  return (
    <div className={LAYOUT}>
      <Form label="Balance" submitLabel="Declare balance" onSubmit={form.submit} isSubmitting={form.isSubmitting} readOnlyReason={readOnlyReason} error={form.formError}>
        <Select label="Account" options={options} value={values.accountId} onChange={(id) => setField("accountId", id)} errorMessage={errors.accountId} isRequired />
        {currency !== undefined && (
          <MoneyField
            label="Balance"
            currency={currency.code}
            scale={currency.scale}
            value={values.balance}
            onChange={(balance) => setField("balance", balance)}
            allowNegative
            description={account?.kind === "LIABILITY" ? "What you owe is negative, like -1500." : "Negative only if the account is overdrawn."}
            errorMessage={errors.balance}
            isRequired
          />
        )}
        <DateTimeField label="At this moment" value={values.at} onChange={(at) => setField("at", at)} timezone={timezone} errorMessage={errors.at} isRequired />
        <TextField
          label="Evidence"
          value={values.evidence}
          onChange={(evidence) => setField("evidence", evidence)}
          description="Optional: where the balance comes from, such as a statement number."
          errorMessage={errors.evidence}
        />
      </Form>
      {account !== undefined && currency !== undefined && (
        <IntegrityResult check={check} account={{ id: account.id, label: accountLabel(account, accounts) }} currency={currency} />
      )}
    </div>
  );
}
