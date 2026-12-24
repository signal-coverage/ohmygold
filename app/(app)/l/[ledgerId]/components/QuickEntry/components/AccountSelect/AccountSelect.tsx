"use client";

import { Select } from "@/components/ui/Select";
import { accountOptions } from "@/lib/accounts/options";
import { useQuickEntry } from "../../hooks";
import type { AccountSelectProps } from "./types";

export function AccountSelect({ label, offered, value, errorMessage, onChange }: AccountSelectProps) {
  const { book } = useQuickEntry();
  return <Select label={label} options={accountOptions(offered, book.accounts)} value={value} onChange={onChange} errorMessage={errorMessage} isRequired />;
}
