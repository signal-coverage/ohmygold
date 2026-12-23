"use client";

import { TextLink } from "@/components/TextLink";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { useFirstSteps } from "./hooks";
import { HINT, LIST, STEP } from "./styles";

/** What to do in a ledger where nothing has been recorded. */
export function FirstSteps() {
  const { steps, canWrite } = useFirstSteps();
  if (!canWrite) {
    return (
      <Alert tone="info" title="Todavía no se registró nada">
        Los saldos y el patrimonio neto aparecen aquí con la primera operación.
      </Alert>
    );
  }
  return (
    <Card title="Primeros pasos" description="Todavía no se registró nada. Así se empieza.">
      <ol aria-label="Primeros pasos" className={LIST}>
        {steps.map((step) => (
          <li key={step.label}>
            <span className={STEP}>
              <TextLink href={step.href}>{step.label}</TextLink>
              {step.isDone && <Badge tone="success">Hecho</Badge>}
            </span>
            <span className={HINT}>{step.hint}</span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
