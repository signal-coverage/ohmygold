"use client";

import { CategoryIcon } from "@/components/CategoryIcon";
import { Badge } from "@/components/ui/Badge";
import { formatInstant, formatTimestamp } from "@/lib/format";
import { useMoneyText } from "@/lib/wallet/hooks";
import { AMOUNT, DETAIL, FIGURES, INCOME, ROW, TITLE, WHAT } from "./styles";
import type { MovementRowProps } from "./types";
import { placeText } from "./utils";

export function MovementRow({ movement }: MovementRowProps) {
  const money = useMoneyText();
  const { direction, description, categoryName, effectiveAt, editedAt, amount, currency, received } = movement;
  const isIncome = direction === "IN";
  return (
    <li className={ROW}>
      <CategoryIcon name={categoryName} isMove={direction === "MOVE"} />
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
    </li>
  );
}
