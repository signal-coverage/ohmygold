"use client";

import { Form } from "@/components/Form";
import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { useToolbarForm } from "./hooks";
import { FIELDS } from "./styles";
import type { ReportToolbarProps } from "./types";

/** What to report on. Applied with its button, so a date still being typed never asks for a report. */
export function ReportToolbar(props: ReportToolbarProps) {
  const { config, context } = props;
  const form = useToolbarForm(props);
  const { values, errors, setField } = form;
  const isDay = config.period === "day";
  return (
    <Form label="Report options" submitLabel="Update report" onSubmit={form.submit} isSubmitting={form.isSubmitting} error={form.formError}>
      <div className={FIELDS}>
        {config.accounts && (
          <Select label="Account" options={config.accounts} value={values.account} onChange={(account) => setField("account", account)} errorMessage={errors.account} isRequired />
        )}
        {!isDay && (
          <TextField
            label="From"
            type="date"
            max={context.today}
            value={values.from}
            onChange={(from) => setField("from", from)}
            description={config.period === "openRange" ? "Leave it empty to start at the beginning." : undefined}
            errorMessage={errors.from}
            isRequired={config.period === "range"}
          />
        )}
        <TextField
          label={isDay ? "As of" : "To"}
          type="date"
          max={isDay ? context.today : undefined}
          value={values.to}
          onChange={(to) => setField("to", to)}
          description={isDay ? "The end of that day. Leave it empty for now." : undefined}
          errorMessage={errors.to}
          isRequired={!isDay}
        />
        {config.hasCurrency && (
          <Select
            label="Currency"
            options={context.currencies.map(({ code }) => ({ value: code, label: code }))}
            value={values.currency}
            onChange={(currency) => setField("currency", currency)}
            errorMessage={errors.currency}
            isRequired
          />
        )}
        <TextField
          label="As recorded on"
          type="date"
          max={context.today}
          value={values.recorded}
          onChange={(recorded) => setField("recorded", recorded)}
          description="Optional. Leaves out what was recorded after that day."
          errorMessage={errors.recorded}
        />
      </div>
    </Form>
  );
}
