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
  const { form, check, account, currency, options, readOnlyReason } = useAssertionForm({ accounts });
  const { values, errors, setField } = form;
  return (
    <div className={LAYOUT}>
      <Form label="Saldo" submitLabel="Declarar saldo" onSubmit={form.submit} isSubmitting={form.isSubmitting} readOnlyReason={readOnlyReason} error={form.formError}>
        <Select label="Cuenta" options={options} value={values.accountId} onChange={(id) => setField("accountId", id)} errorMessage={errors.accountId} isRequired />
        {currency !== undefined && (
          <MoneyField
            label="Saldo"
            currency={currency.code}
            scale={currency.scale}
            value={values.balance}
            onChange={(balance) => setField("balance", balance)}
            allowNegative
            description={account?.kind === "LIABILITY" ? "Lo que usted debe es negativo, como -1500." : "Negativo solo si la cuenta está en descubierto."}
            errorMessage={errors.balance}
            isRequired
          />
        )}
        <DateTimeField label="En este momento" value={values.at} onChange={(at) => setField("at", at)} errorMessage={errors.at} isRequired />
        <TextField
          label="Comprobante"
          value={values.evidence}
          onChange={(evidence) => setField("evidence", evidence)}
          description="Opcional: de dónde sale el saldo, por ejemplo el número de un resumen."
          errorMessage={errors.evidence}
        />
      </Form>
      {account !== undefined && currency !== undefined && (
        <IntegrityResult check={check} account={{ id: account.id, label: accountLabel(account, accounts) }} currency={currency} />
      )}
    </div>
  );
}
