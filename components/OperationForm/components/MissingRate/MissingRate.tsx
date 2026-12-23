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
      <span>Agregue uno con fecha igual o anterior a la operación y regístrela de nuevo, o indique el tipo de cambio solo para esta operación.</span>
      <span className={WAYS_OUT}>
        <TextLink href={rate.addPath(instantOf(form.values.at))}>{`Agregar un tipo de cambio ${rate.base}/${book.functional.code}`}</TextLink>
        <Button variant="secondary" size="sm" onPress={giveRate}>
          Indicar un tipo de cambio solo para esta operación
        </Button>
      </span>
    </Alert>
  );
}
