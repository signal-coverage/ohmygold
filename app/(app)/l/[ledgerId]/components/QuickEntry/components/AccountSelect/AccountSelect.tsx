"use client";

import { Select } from "@/components/ui/Select";
import { accountOptions } from "@/lib/accounts/options";
import { useQuickEntry } from "../../hooks";
import { EMPTY, ERROR, NONE } from "./styles";
import type { AccountSelectProps } from "./types";

export function AccountSelect({ label, offered, emptyText, value, errorMessage, onChange }: AccountSelectProps) {
  const { book } = useQuickEntry();
  if (offered.length === 0 && emptyText !== undefined) {
    return (
      <div className={NONE}>
        <p className={EMPTY}>{emptyText}</p>
        {/* Saving is refused for want of a choice, which there is no field to show it on. */}
        {errorMessage !== undefined && (
          <p role="alert" className={ERROR}>
            {errorMessage}
          </p>
        )}
      </div>
    );
  }
  return <Select label={label} options={accountOptions(offered, book.accounts)} value={value} onChange={onChange} errorMessage={errorMessage} isRequired />;
}
