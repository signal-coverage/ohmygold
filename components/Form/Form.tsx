"use client";

import type { SubmitEvent } from "react";
import { BelowZeroDialog } from "@/components/BelowZeroDialog";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ACTIONS, FORM } from "./styles";
import type { FormProps } from "./types";

/** A form's frame: its fields, what went wrong and its buttons. Read-only means no route submits it, Enter included. */
export function Form({ label, children, submitLabel, submitVariant = "primary", onSubmit, isSubmitting, readOnlyReason, error, belowZero, actions }: FormProps) {
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readOnlyReason === undefined) onSubmit();
  }
  return (
    <>
      <form aria-label={label} noValidate onSubmit={submit} className={FORM}>
        {children}
        {typeof error === "string" ? <Alert tone="danger" title={error} /> : error}
        <div className={ACTIONS}>
          <Button type="submit" variant={submitVariant} isLoading={isSubmitting} disabledReason={readOnlyReason}>
            {submitLabel}
          </Button>
          {actions}
        </div>
      </form>
      <BelowZeroDialog belowZero={belowZero} />
    </>
  );
}
