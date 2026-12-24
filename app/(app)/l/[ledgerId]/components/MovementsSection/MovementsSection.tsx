"use client";

import { QueryState } from "@/components/QueryState";
import { useWalletMovements } from "@/lib/wallet/hooks";
import { HomeSection } from "../HomeSection";
import { MovementRow } from "./components/MovementRow";
import { EMPTY, LIST } from "./styles";

/** The latest movements, newest first. */
export function MovementsSection() {
  const movements = useWalletMovements();
  return (
    <HomeSection title="Movimientos">
      <QueryState query={movements} loadingLabel="Cargando los movimientos" errorTitle="No se pudieron cargar los movimientos">
        {({ items }) =>
          items.length === 0 ? (
            <p className={EMPTY}>Todavía no hay movimientos.</p>
          ) : (
            <ul className={LIST}>
              {items.map((movement) => (
                <MovementRow key={movement.operationId} movement={movement} />
              ))}
            </ul>
          )
        }
      </QueryState>
    </HomeSection>
  );
}
