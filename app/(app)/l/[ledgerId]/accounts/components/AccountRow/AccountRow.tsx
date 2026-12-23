"use client";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useAccountStatus } from "./hooks";
import { CHILDREN, CURRENCY, NAME, ROW } from "./styles";
import type { AccountRowProps } from "./types";

/** One account and, indented below it, the ones inside it. */
export function AccountRow({ node: { account, children } }: AccountRowProps) {
  const { toggle, isPending, readOnlyReason } = useAccountStatus(account);
  const action = account.status === "OPEN" ? "Cerrar" : "Reabrir";
  return (
    <li>
      <div className={ROW}>
        <span className={NAME}>{account.name}</span>
        {account.currency !== undefined && <span className={CURRENCY}>{account.currency}</span>}
        {account.isSystem && <Badge>Sistema</Badge>}
        {account.status === "CLOSED" && <Badge tone="warning">Cerrada</Badge>}
        {!account.isSystem && (
          <Button size="sm" variant="ghost" ariaLabel={`${action} ${account.name}`} isLoading={isPending} disabledReason={readOnlyReason} onPress={toggle}>
            {action}
          </Button>
        )}
      </div>
      {children.length > 0 && (
        <ul aria-label={`Dentro de ${account.name}`} className={CHILDREN}>
          {children.map((child) => (
            <AccountRow key={child.account.id} node={child} />
          ))}
        </ul>
      )}
    </li>
  );
}
