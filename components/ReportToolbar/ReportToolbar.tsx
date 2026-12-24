"use client";

import { Form } from "@/components/Form";
import { Select } from "@/components/ui/Select";
import { DatePicker } from "@/components/ui/DatePicker";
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
    <Form label="Opciones del informe" submitLabel="Actualizar informe" onSubmit={form.submit} isSubmitting={form.isSubmitting} error={form.formError}>
      <div className={FIELDS}>
        {config.accounts && (
          <Select label="Cuenta" options={config.accounts} value={values.account} onChange={(account) => setField("account", account)} errorMessage={errors.account} isRequired />
        )}
        {!isDay && (
          <DatePicker
            label="Desde"
            max={context.today}
            value={values.from}
            onChange={(from) => setField("from", from)}
            description={config.period === "openRange" ? "Déjelo vacío para empezar desde el principio." : undefined}
            errorMessage={errors.from}
            isRequired={config.period === "range"}
          />
        )}
        <DatePicker
          label={isDay ? "A la fecha" : "Hasta"}
          max={isDay ? context.today : undefined}
          value={values.to}
          onChange={(to) => setField("to", to)}
          description={isDay ? "El final de ese día. Déjelo vacío para ahora." : undefined}
          errorMessage={errors.to}
          isRequired={!isDay}
        />
        {config.hasCurrency && (
          <Select
            label="Moneda"
            options={context.currencies.map(({ code }) => ({ value: code, label: code }))}
            value={values.currency}
            onChange={(currency) => setField("currency", currency)}
            errorMessage={errors.currency}
            isRequired
          />
        )}
        <DatePicker
          label="Según lo registrado al"
          max={context.today}
          value={values.recorded}
          onChange={(recorded) => setField("recorded", recorded)}
          description="Opcional. Deja fuera lo registrado después de ese día."
          errorMessage={errors.recorded}
        />
      </div>
    </Form>
  );
}
