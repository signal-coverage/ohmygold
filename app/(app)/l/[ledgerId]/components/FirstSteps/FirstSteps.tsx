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
      <Alert tone="info" title="Nothing has been recorded yet">
        Balances and net worth appear here with the first operation.
      </Alert>
    );
  }
  return (
    <Card title="First steps" description="Nothing has been recorded yet. This is the way to start.">
      <ol aria-label="First steps" className={LIST}>
        {steps.map((step) => (
          <li key={step.label}>
            <span className={STEP}>
              <TextLink href={step.href}>{step.label}</TextLink>
              {step.isDone && <Badge tone="success">Done</Badge>}
            </span>
            <span className={HINT}>{step.hint}</span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
