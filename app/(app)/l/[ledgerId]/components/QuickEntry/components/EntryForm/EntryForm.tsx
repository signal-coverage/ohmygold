"use client";

import { Form } from "@/components/Form";
import { scaleOf } from "@/components/LedgerAmount";
import { MoneyField } from "@/components/MoneyField";
import { Button } from "@/components/ui/Button";
import { DatePicker } from "@/components/ui/DatePicker";
import { TextField } from "@/components/ui/TextField";
import { toLocalDateTime } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ACCOUNT_LABELS } from "../../consts";
import { useQuickEntry } from "../../hooks";
import { askedRate, categoriesFor, currencyOf, destinations, exchangeOf, isMoveTab, moneyAccounts, noDestinationText, receivedText } from "../../utils";
import { AccountSelect } from "../AccountSelect";
import { CategoryPicker } from "../CategoryPicker";
import { NewCategoryModal } from "../NewCategoryModal";
import { RateField } from "../RateField";
import { SavedBefore } from "../SavedBefore";
import { useDraftChanges, useNewCategory, useTodayOnTheWall } from "./hooks";

/** The fields of the chosen tab. */
export function EntryForm() {
  const { form, tab, editing, cancelEdit, book } = useQuickEntry();
  const { currencies, readOnlyReason } = useCurrentLedger();
  const { changeAmount, changeRate, pickAccount } = useDraftChanges();
  const today = useTodayOnTheWall();
  const newCategory = useNewCategory();
  const { values, errors, setField } = form;
  const currency = currencyOf(values.accountId, book) ?? { code: book.functional, scale: scaleOf(currencies, book.functional) };
  const exchange = tab === "CONVERSION" ? exchangeOf(values, book) : undefined;
  const asked = tab === "INCOME" ? askedRate(values, book) : undefined;
  const date = values.date ?? (editing === undefined ? today : toLocalDateTime(editing.effectiveAt).date);
  const isSavedBefore = form.errorCode === "IDEMPOTENCY_CONFLICT" && editing === undefined;

  return (
    <>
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
        {isMoveTab(tab) && (
          <AccountSelect
            label="Hacia"
            offered={destinations(tab, values.accountId, book)}
            emptyText={noDestinationText(tab, values.accountId, book)}
            value={values.toAccountId}
            errorMessage={errors.toAccountId}
            onChange={(id) => pickAccount("toAccountId", id)}
          />
        )}
        <CategoryPicker
          type={tab}
          categories={categoriesFor(tab, book)}
          value={values.categoryId}
          errorMessage={errors.categoryId}
          onChange={(id) => setField("categoryId", id)}
          onNew={newCategory.open}
          readOnlyReason={readOnlyReason}
        />
        <div data-amount>
          <MoneyField label="Importe" currency={currency.code} scale={currency.scale} value={values.amount} onChange={changeAmount} errorMessage={errors.amount} isRequired />
        </div>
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
        <DatePicker label="Fecha" value={date} onChange={(next) => setField("date", next)} errorMessage={errors.date} />
        <TextField label="Nota (opcional)" value={values.note} onChange={(note) => setField("note", note)} errorMessage={errors.note} />
      </Form>
      <NewCategoryModal type={tab} isOpen={newCategory.isOpen} onSaved={newCategory.choose} onClose={newCategory.close} />
    </>
  );
}
