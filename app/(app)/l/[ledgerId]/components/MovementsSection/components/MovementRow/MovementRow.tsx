"use client";

import { CategoryIcon } from "@/components/CategoryIcon";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { formatInstant, formatTimestamp } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useMoneyText } from "@/lib/wallet/hooks";
import { useQuickEntry } from "../../../QuickEntry";
import { ACTIONS, AMOUNT, DETAIL, FIGURES, INCOME, ROW, TITLE, WHAT } from "./styles";
import type { MovementRowProps } from "./types";
import { placeText } from "./utils";

export function MovementRow({ movement, onRemove }: MovementRowProps) {
  const money = useMoneyText();
  const { canWrite } = useCurrentLedger();
  const { form, startEdit } = useQuickEntry();
  const { direction, description, categoryName, categoryIcon, categoryColour, effectiveAt, editedAt, amount, currency, received, draft } = movement;
  const isIncome = direction === "IN";
  return (
    <li className={ROW}>
      <CategoryIcon name={categoryName} icon={categoryIcon} colour={categoryColour} isMove={direction === "MOVE"} />
      <div className={WHAT}>
        <p className={TITLE}>{description}</p>
        <p className={DETAIL}>{placeText(movement)}</p>
        <p className={DETAIL}>{formatInstant(effectiveAt)}</p>
        {editedAt !== undefined && <Badge>{`Editado ${formatTimestamp(editedAt)}`}</Badge>}
      </div>
      <div className={FIGURES}>
        <p className={isIncome ? `${AMOUNT} ${INCOME}` : AMOUNT}>{money(amount, currency, isIncome ? "always" : "auto")}</p>
        {received !== undefined && <p className={DETAIL}>{`Se recibió ${money(received.amount, received.currency)}`}</p>}
      </div>
      {canWrite && (
        <div className={ACTIONS}>
          {draft !== undefined && (
            <Button variant="ghost" size="sm" ariaLabel={`Editar ${description}`} isDisabled={form.isSubmitting} onPress={() => startEdit(movement)}>
              Editar
            </Button>
          )}
          <Button variant="ghost" size="sm" ariaLabel={`Anular ${description}`} isDisabled={form.isSubmitting} onPress={() => onRemove(movement)}>
            Anular
          </Button>
        </div>
      )}
    </li>
  );
}
