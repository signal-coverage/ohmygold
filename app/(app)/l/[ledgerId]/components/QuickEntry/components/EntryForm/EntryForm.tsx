"use client";

import { DateTimeField } from "@/components/DateTimeField";
import { Form } from "@/components/Form";
import { scaleOf } from "@/components/LedgerAmount";
import { MoneyField } from "@/components/MoneyField";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { categoriesOf } from "@/lib/accounts/options";
import { toLocalDateTime } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ACCOUNT_LABELS } from "../../consts";
import { useQuickEntry } from "../../hooks";
import { askedRate, currencyOf, destinations, exchangeOf, moneyAccounts, pressKey, receivedText } from "../../utils";
import { AccountSelect } from "../AccountSelect";
import { CategoryPicker } from "../CategoryPicker";
import { Keypad } from "../Keypad";
import { RateField } from "../RateField";
import { SavedBefore } from "../SavedBefore";
import { useDraftChanges, useNowOnTheWall } from "./hooks";

/** The fields of the chosen tab. */
export function EntryForm() {
  const { form, tab, editing, cancelEdit, book } = useQuickEntry();
  const { currencies, readOnlyReason } = useCurrentLedger();
  const { changeAmount, changeRate, pickAccount } = useDraftChanges();
  const now = useNowOnTheWall();
  const { values, errors, setField } = form;
  const currency = currencyOf(values.accountId, book) ?? { code: book.functional, scale: scaleOf(currencies, book.functional) };
  const exchange = tab === "MOVE" ? exchangeOf(values, book) : undefined;
  const asked = tab === "INCOME" ? askedRate(values, book) : undefined;
  const at = values.at ?? (editing === undefined ? now : toLocalDateTime(editing.effectiveAt));
  const isSavedBefore = form.errorCode === "IDEMPOTENCY_CONFLICT" && editing === undefined;

  return (
    <Form
      label="Movimiento"
      submitLabel="Guardar"
      onSubmit={() => void form.submit()}
      isSubmitting={form.isSubmitting}
      readOnlyReason={readOnlyReason}
      error={isSavedBefore ? <SavedBefore form={form} /> : form.formError}
      actions={
        editing !== undefined && (
          <Button variant="ghost" isDisabled={form.isSubmitting} onPress={cancelEdit}>
            Cancelar
          </Button>
        )
      }
    >
      <AccountSelect label={ACCOUNT_LABELS[tab]} offered={moneyAccounts(book)} value={values.accountId} errorMessage={errors.accountId} onChange={(id) => pickAccount("accountId", id)} />
      {tab === "MOVE" ? (
        <AccountSelect label="Hacia" offered={destinations(values.accountId, book)} value={values.toAccountId} errorMessage={errors.toAccountId} onChange={(id) => pickAccount("toAccountId", id)} />
      ) : (
        <CategoryPicker categories={categoriesOf(book.accounts, tab)} value={values.categoryId} errorMessage={errors.categoryId} onChange={(id) => setField("categoryId", id)} />
      )}
      <div data-amount>
        <MoneyField label="Importe" currency={currency.code} scale={currency.scale} value={values.amount} onChange={changeAmount} errorMessage={errors.amount} isRequired />
      </div>
      <Keypad onKey={(key) => changeAmount(pressKey(values.amount, key))} />
      {exchange !== undefined && (
        <>
          <RateField foreign={exchange.foreign} value={values.rate} onChange={changeRate} errorMessage={errors.rate} />
          <MoneyField
            label="Recibe"
            currency={exchange.to.code}
            scale={exchange.to.scale}
            value={receivedText(values, exchange, book)}
            onChange={(text) => setField("received", text)}
            errorMessage={errors.received}
            isRequired
          />
        </>
      )}
      {asked !== undefined && (
        <RateField foreign={asked} value={values.rate} onChange={changeRate} errorMessage={errors.rate} note="Todavía no hay un valor anterior para esta moneda." />
      )}
      <DateTimeField label="Cuándo" value={at} onChange={(next) => setField("at", next)} errorMessage={errors.at} />
      <TextField label="Nota (opcional)" value={values.note} onChange={(note) => setField("note", note)} errorMessage={errors.note} />
    </Form>
  );
}
