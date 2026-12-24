"use client";

import { Select } from "@/components/ui/Select";
import { accountOptions } from "@/lib/accounts/options";
import { useQuickEntry } from "../../hooks";
import { EMPTY } from "./styles";
import type { AccountSelectProps } from "./types";

export function AccountSelect({ label, offered, emptyText, value, errorMessage, onChange }: AccountSelectProps) {
  const { book } = useQuickEntry();
  if (offered.length === 0 && emptyText !== undefined) return <p className={EMPTY}>{emptyText}</p>;
  return <Select label={label} options={accountOptions(offered, book.accounts)} value={value} onChange={onChange} errorMessage={errorMessage} isRequired />;
}
