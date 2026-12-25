"use client";

import { useState } from "react";
import { QueryState } from "@/components/QueryState";
import { TextLink } from "@/components/TextLink";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ledgerPath } from "@/lib/ledger/routes";
import { useWalletMovements } from "@/lib/wallet/hooks";
import type { WalletMovement } from "@/lib/wallet/types";
import { HomeSection } from "../HomeSection";
import { RemoveDialog } from "../RemoveDialog";
import { MovementRow } from "./components/MovementRow";
import { EMPTY, LIST } from "./styles";

/** The latest movements, newest first. */
export function MovementsSection() {
  const movements = useWalletMovements();
  const { ledgerId } = useCurrentLedger();
  // Held here and not by the row, which leaves the list when an annulment is saved and its reply lost.
  const [removing, setRemoving] = useState<WalletMovement>();
  return (
    <HomeSection title="Movimientos">
      <QueryState query={movements} loadingLabel="Cargando los movimientos" errorTitle="No se pudieron cargar los movimientos">
        {({ items, hasMore }) =>
          items.length === 0 ? (
            <p className={EMPTY}>Todavía no hay movimientos.</p>
          ) : (
            <>
              <ul className={LIST}>
                {items.map((movement) => (
                  <MovementRow key={movement.operationId} movement={movement} onRemove={setRemoving} />
                ))}
              </ul>
              {hasMore && <TextLink href={ledgerPath(ledgerId, "/journal")}>Ver todos</TextLink>}
            </>
          )
        }
      </QueryState>
      <RemoveDialog movement={removing} onClose={() => setRemoving(undefined)} />
    </HomeSection>
  );
}
