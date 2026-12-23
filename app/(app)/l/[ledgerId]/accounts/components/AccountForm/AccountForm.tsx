"use client";

import { Form } from "@/components/Form";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { KIND_OPTIONS, NO_PARENT, SUBTYPE_OPTIONS } from "./consts";
import { useAccountForm } from "./hooks";
import type { AccountFormProps } from "./types";
import { holdsMoney, parentOptions } from "./utils";

export function AccountForm({ accounts, onDone }: AccountFormProps) {
  const { form, currencies, changeKind, readOnlyReason } = useAccountForm(accounts, onDone);
  const { values, errors, setField } = form;
  return (
    <Form
      label="New account"
      submitLabel="Create account"
      onSubmit={form.submit}
      isSubmitting={form.isSubmitting}
      readOnlyReason={readOnlyReason}
      error={form.formError}
      actions={
        <Button variant="ghost" onPress={onDone}>
          Cancel
        </Button>
      }
    >
      <Select label="Kind" options={KIND_OPTIONS} value={values.kind} onChange={changeKind} errorMessage={errors.kind} isRequired />
      <TextField label="Name" value={values.name} onChange={(name) => setField("name", name)} errorMessage={errors.name} isRequired />
      {holdsMoney(values.kind) && (
        <>
          <Select label="Type" options={SUBTYPE_OPTIONS} value={values.subtype} onChange={(subtype) => setField("subtype", subtype)} errorMessage={errors.subtype} isRequired />
          <Select
            label="Currency"
            description="An account holds one currency, for good."
            options={currencies}
            value={values.currency}
            onChange={(currency) => setField("currency", currency)}
            errorMessage={errors.currency}
            isRequired
          />
        </>
      )}
      <Select
        label="Inside"
        options={[NO_PARENT, ...parentOptions(accounts, values.kind)]}
        value={values.parentId}
        onChange={(parentId) => setField("parentId", parentId)}
        errorMessage={errors.parentId}
      />
      <TextField
        label="Open since"
        type="date"
        description="Nothing can be recorded in it before this day."
        value={values.openedAt}
        onChange={(openedAt) => setField("openedAt", openedAt)}
        errorMessage={errors.openedAt}
        isRequired
      />
    </Form>
  );
}
