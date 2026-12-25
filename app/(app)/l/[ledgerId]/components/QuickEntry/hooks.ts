"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { appCodeOf } from "@/lib/forms/errors";
import { useForm } from "@/lib/forms/useForm";
import { toLocalDateTime, wallClock } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshBooks } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import type { WalletMovement } from "@/lib/wallet/types";
import { EMPTY_VALUES, KEEPS_INSTANT, QuickEntryContext } from "./consts";
import type { Book, QuickEntryCommand, QuickEntryContextValue, QuickEntryTab, QuickEntryValues } from "./types";
import { commandSchema, draftValues, isRelabel, onDay, tabOf, valuesForAnotherTab } from "./utils";

export function useQuickEntry(): QuickEntryContextValue {
  const context = useContext(QuickEntryContext);
  if (context === null) throw new Error("useQuickEntry needs a QuickEntryProvider above it");
  return context;
}

/**
 * Brings the panel into view and puts the focus on its amount when an edit starts, since it may be far from the movement
 * that was chosen. Returns the ref of the panel.
 */
export function useShowOnEdit(editStarts: number) {
  const panel = useRef<HTMLElement>(null);
  // What was started before the panel was on screen is not shown again.
  const shown = useRef(editStarts);
  useEffect(() => {
    if (shown.current === editStarts) return;
    shown.current = editStarts;
    panel.current?.scrollIntoView({ block: "nearest" });
    // The tab being left stays on screen a moment, inert and no longer a tab panel, with an amount of its own.
    panel.current?.querySelector<HTMLInputElement>("[role=tabpanel] [data-amount] input")?.focus();
  }, [editStarts]);
  return panel;
}

/**
 * Dates an attempt at a new movement: the time of day it is made, on the picked day or else today. The same attempt gets
 * the same instant, so a retry or a double click repeats the request. A refusal saved nothing, so what is sent after one
 * is dated when it is made. Two are the exception: a busy ledger says nothing of an earlier attempt that may have been
 * saved with its reply lost, and going below zero is a question, answered by sending the same request. A person who leaves
 * that question unanswered gives the attempt up: nothing was saved, and `forgetAsked` drops its instant.
 */
function useInstantOfAttempt() {
  const taken = useRef(new Map<string, string>());
  /** The attempt last asked about. */
  const asked = useRef<string>(undefined);
  function forgetAsked() {
    if (asked.current !== undefined) taken.current.delete(asked.current);
  }
  async function dated(date: string | undefined, request: object, send: (instant: string) => Promise<unknown>) {
    const now = wallClock();
    // Today picked by hand is the same attempt as today left untouched.
    const attempt = JSON.stringify([date === toLocalDateTime(now).date ? undefined : date, request]);
    const instant = taken.current.get(attempt) ?? onDay(now, date);
    taken.current.set(attempt, instant);
    try {
      await send(instant);
    } catch (error) {
      const code = appCodeOf(error);
      if (code !== undefined && !KEEPS_INSTANT.includes(code)) taken.current.delete(attempt);
      if (code === "BALANCE_BELOW_ZERO") asked.current = attempt;
      throw error;
    }
  }
  return { dated, forgetAsked };
}

export function useQuickEntryState(): QuickEntryContextValue {
  const { ledgerId, ledger, currencies } = useCurrentLedger();
  const accounts = trpc.account.list.useQuery({ ledgerId });
  const categories = trpc.category.list.useQuery({ ledgerId });
  const refreshBooks = useRefreshBooks();
  // Settled, not only succeeded: when the reply is lost the movement may exist all the same.
  const record = trpc.wallet.record.useMutation({ onSettled: refreshBooks });
  const assign = trpc.category.assign.useMutation({ onSettled: refreshBooks });
  const [tab, setTabState] = useState<QuickEntryTab>("EXPENSE");
  const [editing, setEditing] = useState<WalletMovement>();
  const [editStarts, setEditStarts] = useState(0);
  const { dated, forgetAsked } = useInstantOfAttempt();
  const toast = useToast();
  // The same as `editing`, for whoever asks renders later: an annulment is answered after it was asked for.
  const editedId = useRef<string>(undefined);
  const book: Book = { accounts: accounts.data ?? [], categories: categories.data ?? [], currencies, functional: ledger.functionalCurrency };
  const form = useForm<QuickEntryValues, QuickEntryCommand>({
    schema: commandSchema(tab, book),
    initial: EMPTY_VALUES,
    resetOnSuccess: true,
    canConfirmBelowZero: true,
    onSubmit: save,
  });

  async function save(command: QuickEntryCommand, { idempotencyKey, confirmed }: { idempotencyKey: string; confirmed: boolean }) {
    if (editing !== undefined && isRelabel(editing, form.values, command)) {
      // What the last record warned of says nothing of this save.
      record.reset();
      await assign.mutateAsync({ ledgerId, operationId: editing.operationId, categoryId: command.movement.categoryId });
    } else {
      await write(command, idempotencyKey, confirmed);
    }
    // Said here: the panel only empties, and the list and the balances take a moment to show the movement.
    toast.success(editing === undefined ? "Movimiento guardado" : "Cambios guardados");
    edit(undefined);
  }

  /** Records a new movement, or the one that replaces what is being edited. */
  async function write({ date, movement }: QuickEntryCommand, idempotencyKey: string, confirmed: boolean) {
    const request = { ...movement, idempotencyKey, ...(editing !== undefined && { replaces: editing.operationId }) };
    // Whether it was confirmed is how the request is sent, not part of it: confirming repeats the attempt.
    const send = (instant: string) => record.mutateAsync({ ledgerId, movement: { ...request, at: instant }, confirmed });
    await (editing === undefined ? dated(date, request, send) : send(onDay(editing.effectiveAt, date)));
  }

  function edit(movement: WalletMovement | undefined) {
    editedId.current = movement?.operationId;
    setEditing(movement);
  }

  function setTab(next: QuickEntryTab) {
    if (next === tab) return;
    setTabState(next);
    // Replaced, so the errors go too: what was wrong with one tab says nothing of another.
    form.replaceValues(valuesForAnotherTab(form.values));
  }

  /** A new key: what is saved after entering or leaving an edit is never a retry of what came before. */
  function fill(values: QuickEntryValues, movement: WalletMovement | undefined) {
    edit(movement);
    form.replaceValues(values);
    form.renewKey();
  }

  // A save in flight ends by writing over whatever the panel holds then, so meanwhile the panel is not refilled.
  function startEdit(movement: WalletMovement) {
    if (form.isSubmitting || movement.draft === undefined) return;
    setTabState(tabOf(movement, movement.draft));
    fill(draftValues(movement.draft), movement);
    setEditStarts((count) => count + 1);
  }

  function cancelEdit() {
    if (!form.isSubmitting) fill(EMPTY_VALUES, undefined);
  }

  function forgetRemoved(operationId: string) {
    if (editedId.current === operationId) fill(EMPTY_VALUES, undefined);
  }

  // Of the last save only: the next one forgets it as it starts.
  const isDuplicate = (record.data?.warnings.length ?? 0) > 0;

  const question = form.belowZero;
  const belowZero = question && {
    ...question,
    cancel: () => {
      forgetAsked();
      question.cancel();
    },
  };

  return { form: { ...form, belowZero }, tab, setTab, editing, startEdit, cancelEdit, forgetRemoved, book, accounts, categories, editStarts, isDuplicate };
}
