"use client";

import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { accountOptions } from "@/lib/accounts/options";
import { FIRST_DATE, LAST_DATE } from "@/lib/format";
import { ALL_ACCOUNTS } from "./consts";
import { useFilterDraft } from "./hooks";
import { BAR } from "./styles";
import type { FilterBarProps } from "./types";

export function FilterBar({ accounts, filters, onChange }: FilterBarProps) {
  const { draft, change, errors } = useFilterDraft(filters, onChange);
  return (
    <div role="group" aria-label="Filtros" className={BAR}>
      <Select
        label="Cuenta"
        options={[ALL_ACCOUNTS, ...accountOptions(accounts, accounts)]}
        value={draft.accountId ?? ALL_ACCOUNTS.value}
        onChange={(id) => change({ accountId: id === ALL_ACCOUNTS.value ? undefined : id })}
      />
      <TextField
        label="Desde"
        type="date"
        min={FIRST_DATE}
        max={LAST_DATE}
        value={draft.from ?? ""}
        onChange={(from) => change({ from: from || undefined })}
        errorMessage={errors.from}
      />
      <TextField
        label="Hasta"
        type="date"
        min={FIRST_DATE}
        max={LAST_DATE}
        value={draft.to ?? ""}
        onChange={(to) => change({ to: to || undefined })}
        errorMessage={errors.to}
      />
    </div>
  );
}
