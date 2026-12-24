"use client";

import { useContext, useRef, useState } from "react";
import { appCodeOf } from "@/lib/forms/errors";
import { useForm } from "@/lib/forms/useForm";
import { wallClock } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshBooks } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import type { WalletMovement } from "@/lib/wallet/types";
import { EMPTY_VALUES, QuickEntryContext } from "./consts";
import type { Book, QuickEntryCommand, QuickEntryContextValue, QuickEntryTab, QuickEntryValues } from "./types";
import { commandSchema, currencyOf, draftValues } from "./utils";

export function useQuickEntry(): QuickEntryContextValue {
  const context = useContext(QuickEntryContext);
  if (context === null) throw new Error("useQuickEntry needs a QuickEntryProvider above it");
  return context;
}

/**
 * Dates an attempt at a movement that is to be dated "now". The same attempt gets the same instant, so a retry or a double
 * click repeats the request. A refusal saved nothing, so what is sent after one is dated when it is made. A busy ledger is
 * the exception: it says nothing of an earlier attempt that may have been saved with its reply lost.
 */
function useInstantOfAttempt() {
  const taken = useRef(new Map<string, string>());
  return async function dated(attempt: string, send: (instant: string) => Promise<unknown>) {
    const instant = taken.current.get(attempt) ?? wallClock();
    taken.current.set(attempt, instant);
    try {
      await send(instant);
    } catch (error) {
      const code = appCodeOf(error);
      if (code !== undefined && code !== "CONCURRENCY") taken.current.delete(attempt);
      throw error;
    }
  };
}

export function useQuickEntryState(): QuickEntryContextValue {
  const { ledgerId, ledger, currencies } = useCurrentLedger();
  const accounts = trpc.account.list.useQuery({ ledgerId });
  const refreshBooks = useRefreshBooks();
  // Settled, not only succeeded: when the reply is lost the movement may exist all the same.
  const record = trpc.wallet.record.useMutation({ onSettled: refreshBooks });
  const [tab, setTabState] = useState<QuickEntryTab>("EXPENSE");
  const [editing, setEditing] = useState<WalletMovement>();
  const dated = useInstantOfAttempt();
  const book: Book = { accounts: accounts.data ?? [], currencies, functional: ledger.functionalCurrency };
  const form = useForm<QuickEntryValues, QuickEntryCommand>({
    schema: commandSchema(tab, book, editing?.effectiveAt),
    initial: EMPTY_VALUES,
    resetOnSuccess: true,
    onSubmit: save,
  });

  async function save({ at, movement }: QuickEntryCommand, { idempotencyKey }: { idempotencyKey: string }) {
    const request = { ...movement, idempotencyKey, ...(editing !== undefined && { replaces: editing.operationId }) };
    const send = (instant: string) => record.mutateAsync({ ledgerId, movement: { ...request, at: instant } });
    const date = at ?? editing?.effectiveAt;
    try {
      await (date === undefined ? dated(JSON.stringify(request), send) : send(date));
    } catch (error) {
      if (request.kind === "INCOME" && appCodeOf(error) === "RATE_NOT_FOUND") form.setField("rateAskedFor", currencyOf(request.accountId, book)?.code ?? null);
      throw error;
    }
    setEditing(undefined);
  }

  function setTab(next: QuickEntryTab) {
    setTabState(next);
    // What was wrong with one tab says nothing of another.
    form.replaceValues(form.values);
  }

  /** A new key: what is saved after entering or leaving an edit is never a retry of what came before. */
  function fill(values: QuickEntryValues, movement: WalletMovement | undefined) {
    setEditing(movement);
    form.replaceValues(values);
    form.renewKey();
  }

  function startEdit(movement: WalletMovement) {
    if (movement.draft === undefined) return;
    setTabState(movement.draft.kind);
    fill(draftValues(movement.draft), movement);
  }

  return { form, tab, setTab, editing, startEdit, cancelEdit: () => fill(EMPTY_VALUES, undefined), book, accounts };
}
