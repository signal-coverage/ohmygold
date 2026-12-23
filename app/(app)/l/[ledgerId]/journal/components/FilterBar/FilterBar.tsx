"use client";

import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { accountOptions } from "@/lib/accounts/options";
import { ALL_ACCOUNTS } from "./consts";
import { useFilterDraft } from "./hooks";
import { BAR } from "./styles";
import type { FilterBarProps } from "./types";

export function FilterBar({ accounts, filters, onChange }: FilterBarProps) {
  const { draft, change, isBackwards } = useFilterDraft(filters, onChange);
  return (
    <div role="group" aria-label="Filters" className={BAR}>
      <Select
        label="Account"
        options={[ALL_ACCOUNTS, ...accountOptions(accounts, accounts)]}
        value={draft.accountId ?? ALL_ACCOUNTS.value}
        onChange={(id) => change({ accountId: id === ALL_ACCOUNTS.value ? undefined : id })}
      />
      <TextField label="From" type="date" value={draft.from ?? ""} onChange={(from) => change({ from: from || undefined })} />
      <TextField
        label="To"
        type="date"
        value={draft.to ?? ""}
        onChange={(to) => change({ to: to || undefined })}
        errorMessage={isBackwards ? "This is before the start, so it is not applied." : undefined}
      />
    </div>
  );
}
