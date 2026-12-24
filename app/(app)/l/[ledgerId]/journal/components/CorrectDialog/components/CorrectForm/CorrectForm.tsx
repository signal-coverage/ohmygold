"use client";

import { OperationForm } from "@/components/OperationForm";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { TextField } from "@/components/ui/TextField";
import { useCorrection } from "./hooks";
import type { CorrectFormProps } from "./types";

/** R2: a correction reverses the original and records its replacement in one step. */
export function CorrectForm({ item, accounts, categories, onDone }: CorrectFormProps) {
  const { original, reason, reasonError, changeReason, hasReason, redateIfLocked, setRedate, firstOpenDay, relabel, save } = useCorrection({ item, accounts, onDone });
  if (original === undefined) {
    return (
      <Alert tone="info" title="Esta operación no se puede corregir aquí">
        Este formulario no puede leerla tal como está registrada, y guardarla podría cambiar dónde quedan sus importes. Anúlela y regístrela de nuevo; para cambiar solo su categoría, use «Cambiar categoría».
      </Alert>
    );
  }
  const isReasonLost = original.type === "ADJUSTMENT" || original.values.overrideBase !== undefined;
  return (
    <OperationForm
      type={original.type}
      accounts={accounts}
      categories={categories}
      original={{ values: original.values, effectiveAt: item.effectiveAt, bookedValue: original.bookedValue }}
      submitLabel="Guardar corrección"
      relabelSubmitLabel="Guardar categoría"
      onSubmit={save}
      onRelabel={relabel}
      validateHeader={hasReason}
      header={(isRelabel) => (
        <>
          {isRelabel ? (
            <p>Solo cambia la categoría: no se anula nada ni hace falta un motivo.</p>
          ) : (
            <>
              <p>La original se anula y esta toma su lugar. Las dos quedan en Movimientos.</p>
              <TextField label="¿Por qué se corrige?" value={reason} onChange={changeReason} errorMessage={reasonError} isRequired />
              {isReasonLost && <Alert tone="info" title="La sección Movimientos no muestra el motivo original, así que escríbalo de nuevo abajo." />}
            </>
          )}
          {firstOpenDay !== undefined && (
            <Checkbox label={`Si su fecha está bloqueada, moverla al primer día abierto, ${firstOpenDay}`} isSelected={redateIfLocked} onChange={setRedate} />
          )}
        </>
      )}
      actions={
        <Button variant="ghost" onPress={onDone}>
          Cancelar
        </Button>
      }
    />
  );
}
