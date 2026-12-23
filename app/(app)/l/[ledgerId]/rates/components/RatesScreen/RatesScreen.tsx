"use client";

import { PageHeader } from "@/components/PageHeader";
import { QueryState } from "@/components/QueryState";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { RateForm } from "../RateForm";
import { RateTable } from "../RateTable";
import { useRatesScreen } from "./hooks";
import { SCREEN } from "./styles";

export function RatesScreen() {
  const { rates, readOnlyReason, start, open, close } = useRatesScreen();
  return (
    <div className={SCREEN}>
      <PageHeader
        title="Tipos de cambio"
        description="Cuánto valía cada moneda y desde cuándo. Un tipo de cambio erróneo se corrige con uno nuevo, y ambos quedan."
        actions={
          <Button onPress={() => open({})} disabledReason={readOnlyReason}>
            Agregar tipo de cambio
          </Button>
        }
      />
      <QueryState query={rates} loadingLabel="Cargando tipos de cambio" errorTitle="No se pudieron cargar los tipos de cambio">
        {(list) => (
          <>
            <RateTable rates={list} onCorrect={(target) => open({ target })} />
            <Modal title={start?.target === undefined ? "Agregar tipo de cambio" : "Corregir tipo de cambio"} isOpen={start !== undefined} onClose={close}>
              {start !== undefined && <RateForm rates={list} start={start} onDone={close} />}
            </Modal>
          </>
        )}
      </QueryState>
    </div>
  );
}
