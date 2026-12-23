"use client";

import { TextLink } from "@/components/TextLink";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { WAYS_OUT } from "./styles";
import type { MissingRateProps } from "./types";
import { instantOf } from "./utils";

/** The server had no usable rate: says so and offers both ways on. The draft waits on this page meanwhile. */
export function MissingRate({ form, book, rate }: MissingRateProps) {
  function giveRate() {
    form.setField("overrideBase", rate.base);
    form.clearError();
  }
  return (
    <Alert tone="danger" title={form.formError ?? ""}>
      <span>Add one dated on or before the operation and record it again, or give the rate for this operation only.</span>
      <span className={WAYS_OUT}>
        <TextLink href={rate.addPath(instantOf(form.values.at, book))}>{`Add a ${rate.base}/${book.functional.code} rate`}</TextLink>
        <Button variant="secondary" size="sm" onPress={giveRate}>
          Give a rate for this operation only
        </Button>
      </span>
    </Alert>
  );
}
